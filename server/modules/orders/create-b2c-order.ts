import type {
  B2COrder,
  ContactParty,
  ElectronicPaymentMethod,
  PaymentReceipt,
  PricingQuote,
  ScheduleType,
  ServiceType,
} from "../../shared/types.ts";
import {
  calculateDistanceQuote,
  type DistanceMatrixPort,
  type PricingRulePort,
} from "../pricing/calculator.ts";
import { DISCOUNT_MESSAGES, evaluateDiscount, normalizeCode, type DiscountRepository } from "../pricing/discounts.ts";
import type { PaymentGatewayPort } from "../payments/ports.ts";
import { sanitizeReceiptUrl } from "../operations/intake-window.ts";
import type {
  ClockPort,
  IdGeneratorPort,
  OperationsControlPort,
  OrderRepository,
} from "./ports.ts";

export interface B2COrderDeps {
  orders: OrderRepository;
  operations: OperationsControlPort;
  distanceMatrix: DistanceMatrixPort;
  pricingRules: PricingRulePort;
  paymentGateway: PaymentGatewayPort;
  /** Admin-defined flat fee between two areas; overrides the distance price. */
  zonePricing?: {
    findFixedFee(fromArea: string, toArea: string, serviceType: ServiceType): Promise<number | null>;
    findPairDistanceKm?(fromArea: string, toArea: string): Promise<number | null>;
  };
  /** Discount codes; absent when none are offered. */
  discounts?: DiscountRepository;
  clock: ClockPort;
  ids: IdGeneratorPort;
}

export interface QuoteB2COrderInput {
  sender: ContactParty;
  recipient: ContactParty;
  parcelBrief: string;
  serviceType: ServiceType;
  scheduleType: ScheduleType;
  scheduledAt?: Date | null;
  discountCode?: string;
  /** The signed-in customer, used to count how often a code was used. */
  customerId?: string | null;
}

export interface ConfirmB2COrderInput extends QuoteB2COrderInput {
  customerId: string | null;
  paymentMethod: ElectronicPaymentMethod;
  receiptUrl?: string | null;
}

export type QuoteB2COrderResult =
  | { ok: true; quote: PricingQuote }
  | {
      ok: false;
      error:
        | "OrdersPaused"
        | "InvalidParty"
        | "InvalidAddress"
        | "InvalidDistance"
        | "InvalidSchedule"
        | "InvalidDiscount";
      messageAr: string;
      messageEn: string;
    };

export type ConfirmB2COrderResult =
  | { ok: true; order: B2COrder; receipt: PaymentReceipt }
  | {
      ok: false;
      error:
        | "OrdersPaused"
        | "InvalidParty"
        | "InvalidAddress"
        | "InvalidDistance"
        | "InvalidSchedule"
        | "InvalidDiscount"
        | "PaymentFailed";
      messageAr: string;
      messageEn: string;
      orderId?: string;
    };

export type GuestTrackingResult =
  | { ok: true; order: B2COrder }
  | {
      ok: false;
      error: "NotFoundOrUnauthorized";
      messageAr: string;
      messageEn: string;
    };

function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

/** Who a discount use is counted against: the account, or the sender's phone for a guest. */
function discountCustomerKey(input: QuoteB2COrderInput): string {
  return input.customerId ?? `phone:${normalizePhone(input.sender.phone)}`;
}

/** The quote with a discount code applied, or a refusal. Nothing is counted yet. */
async function withDiscount(
  deps: B2COrderDeps,
  input: QuoteB2COrderInput,
  quote: PricingQuote,
): Promise<{ ok: true; quote: PricingQuote } | { ok: false; messageAr: string }> {
  const code = input.discountCode ? normalizeCode(input.discountCode) : "";
  if (!code) return { ok: true, quote };
  const found = deps.discounts ? await deps.discounts.findByCode(code) : null;
  const used = found && deps.discounts ? await deps.discounts.usesBy(found.id, discountCustomerKey(input)) : 0;
  const result = evaluateDiscount(found, quote.feeAmount, deps.clock.now(), used);
  if (!result.ok) return { ok: false, messageAr: DISCOUNT_MESSAGES[result.reason] };
  return {
    ok: true,
    quote: {
      ...quote,
      feeAmount: result.finalFee,
      originalFee: quote.feeAmount,
      discountAmount: result.amount,
      discountCode: code,
    },
  };
}

function invalidDiscount(messageAr: string) {
  return { ok: false as const, error: "InvalidDiscount" as const, messageAr, messageEn: "Discount code rejected" };
}

function isValidParty(party: ContactParty): boolean {
  return (
    party.name.trim().length > 0 &&
    normalizePhone(party.phone).length >= 7
  );
}

function validateSchedule(
  scheduleType: ScheduleType,
  scheduledAt: Date | null | undefined,
  now: Date,
): boolean {
  if (scheduleType === "IMMEDIATE") return true;
  return scheduledAt instanceof Date && scheduledAt.getTime() > now.getTime();
}

/**
 * Computes an upfront distance-based delivery fee quote for a B2C order
 * after verifying that platform order intake is currently active.
 */
export async function quoteB2COrder(
  deps: B2COrderDeps,
  input: QuoteB2COrderInput,
): Promise<QuoteB2COrderResult> {
  const intake = await deps.operations.isAcceptingOrders();
  if (!intake.accepting) {
    return {
      ok: false,
      error: "OrdersPaused",
      messageAr: intake.pauseMessageAr,
      messageEn: intake.pauseMessageEn,
    };
  }

  if (
    !isValidParty(input.sender) ||
    !isValidParty(input.recipient) ||
    input.parcelBrief.trim().length === 0
  ) {
    return {
      ok: false,
      error: "InvalidParty",
      messageAr: "يرجى إدخال بيانات المرسل والمستلم ووصف الطرد بشكل صحيح",
      messageEn: "Sender, recipient, and parcel brief are required",
    };
  }

  if (!validateSchedule(input.scheduleType, input.scheduledAt, deps.clock.now())) {
    return {
      ok: false,
      error: "InvalidSchedule",
      messageAr: "موعد الاستلام المجدول غير صالح",
      messageEn: "Scheduled pickup time must be in the future",
    };
  }

  const quoteRes = await calculateDistanceQuote(
    {
      distanceMatrix: deps.distanceMatrix,
      pricingRules: deps.pricingRules,
      generateId: (p) => deps.ids.nextId(p),
      now: () => deps.clock.now(),
    },
    input.sender.address,
    input.recipient.address,
    input.serviceType,
  );

  if (!quoteRes.ok) {
    return {
      ok: false,
      error: quoteRes.error,
      messageAr: "تعذر احتساب رسوم التوصيل للعنوان المحدد",
      messageEn: "Could not calculate delivery fee for the provided addresses",
    };
  }

  const fixed = await deps.zonePricing?.findFixedFee(
    input.sender.address.area,
    input.recipient.address.area,
    input.serviceType,
  );
  const pairDistanceKm = await deps.zonePricing?.findPairDistanceKm?.(
    input.sender.address.area,
    input.recipient.address.area,
  );
  const priced: PricingQuote = {
    ...quoteRes.quote,
    ...(fixed !== undefined && fixed !== null ? { feeAmount: fixed, fixedZonePricing: true } : {}),
    ...(typeof pairDistanceKm === "number" && pairDistanceKm > 0 ? { distanceKm: pairDistanceKm } : {}),
  };
  const discounted = await withDiscount(deps, input, priced);
  return discounted.ok ? discounted : invalidDiscount(discounted.messageAr);
}

/**
 * Creates a B2C order, recalculates the authoritative server-side fee,
 * and executes electronic payment before queuing for courier assignment.
 */
export async function confirmAndPayB2COrder(
  deps: B2COrderDeps,
  input: ConfirmB2COrderInput,
): Promise<ConfirmB2COrderResult> {
  const quoteResult = await quoteB2COrder(deps, input);
  if (!quoteResult.ok) {
    return quoteResult;
  }

  const now = deps.clock.now();
  const orderId = deps.ids.nextId("ord");
  const trackingNumber = deps.ids.nextTrackingNumber();

  const draftOrder: B2COrder = {
    orderId,
    trackingNumber,
    customerId: input.customerId,
    isGuest: input.customerId === null,
    sender: input.sender,
    recipient: input.recipient,
    parcelBrief: input.parcelBrief.trim(),
    serviceType: input.serviceType,
    scheduleType: input.scheduleType,
    scheduledAt: input.scheduledAt ?? null,
    quote: quoteResult.quote,
    status: "CREATED",
    assignedCourierName: null,
    receipt: null,
    timeline: [{ status: "CREATED", occurredAt: now }],
    createdAt: now,
  };

  const discount = quoteResult.quote.discountCode;
  if (discount && deps.discounts) {
    // Count the use now so two orders cannot both take the last one.
    const taken = await deps.discounts.reserve({
      code: discount,
      customerKey: discountCustomerKey(input),
      orderId,
      fee: quoteResult.quote.originalFee ?? quoteResult.quote.feeAmount,
      now,
    });
    if (!taken.ok) return invalidDiscount(DISCOUNT_MESSAGES[taken.reason]);
  }

  const charge = await deps.paymentGateway.charge({
    orderId,
    amount: quoteResult.quote.feeAmount,
    currency: "ILS",
    method: input.paymentMethod,
  });

  if (!charge.ok) {
    if (discount) await deps.discounts?.release(orderId);
    await deps.orders.save(draftOrder);
    return {
      ok: false,
      error: "PaymentFailed",
      messageAr: "فشلت عملية الدفع الإلكتروني ولم يتم اعتماد الطلب",
      messageEn: `Electronic payment failed: ${charge.reason}`,
      orderId,
    };
  }

  const receipt: PaymentReceipt = {
    transactionId: charge.transactionId,
    amount: quoteResult.quote.feeAmount,
    currency: "ILS",
    method: input.paymentMethod,
    receiptUrl: sanitizeReceiptUrl(input.receiptUrl),
    paidAt: charge.paidAt,
    status: "PENDING_REVIEW",
  };

  const confirmedOrder: B2COrder = {
    ...draftOrder,
    status: "AWAITING_COURIER_ASSIGNMENT",
    receipt,
    timeline: [
      ...draftOrder.timeline,
      { status: "AWAITING_COURIER_ASSIGNMENT", occurredAt: charge.paidAt },
    ],
  };

  try {
    await deps.orders.save(confirmedOrder);
  } catch (error) {
    if (discount) await deps.discounts?.release(orderId);
    throw error;
  }
  return { ok: true, order: confirmedOrder, receipt };
}

/**
 * Authorizes guest order tracking using trackingNumber + sender or recipient phone.
 */
export async function lookupGuestOrder(
  deps: Pick<B2COrderDeps, "orders">,
  query: { trackingNumber: string; phone: string },
): Promise<GuestTrackingResult> {
  const order = await deps.orders.findByTrackingNumber(
    query.trackingNumber.trim(),
  );
  const targetPhone = normalizePhone(query.phone);

  if (!order || targetPhone.length === 0) {
    return {
      ok: false,
      error: "NotFoundOrUnauthorized",
      messageAr: "تعذر العثور على الطلب أو التحقق من رقم الهاتف",
      messageEn: "Order not found or phone verification failed",
    };
  }

  const senderPhone = normalizePhone(order.sender.phone);
  const recipientPhone = normalizePhone(order.recipient.phone);
  if (targetPhone !== senderPhone && targetPhone !== recipientPhone) {
    return {
      ok: false,
      error: "NotFoundOrUnauthorized",
      messageAr: "تعذر العثور على الطلب أو التحقق من رقم الهاتف",
      messageEn: "Order not found or phone verification failed",
    };
  }

  return { ok: true, order };
}
