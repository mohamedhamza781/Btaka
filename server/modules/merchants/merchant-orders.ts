import type { DistanceMatrixPort } from "../pricing/calculator.ts";
import type { PaymentGatewayPort } from "../payments/ports.ts";
import { sanitizeReceiptUrl } from "../operations/intake-window.ts";
import type { Address, ServiceType } from "../../shared/types.ts";
import type {
  ClockPort,
  IdGeneratorPort,
  OperationsControlPort,
} from "../orders/ports.ts";
import type {
  AdminNotificationPort,
  B2BOrderRepository,
  MerchantAgreementPort,
} from "./ports.ts";
import type {
  B2BOrder,
  CreateB2BOrderInput,
  MerchantAgreement,
  MerchantOrderView,
} from "./types.ts";

export interface MerchantOrderDeps {
  agreements: MerchantAgreementPort;
  orders: B2BOrderRepository;
  operations: OperationsControlPort;
  distanceMatrix: DistanceMatrixPort;
  paymentGateway: PaymentGatewayPort;
  adminNotify: AdminNotificationPort;
  /** Fixed neighborhood price; the merchant agreement applies when it is null. */
  zonePricing?: {
    findFixedFee(fromArea: string, toArea: string, serviceType: ServiceType): Promise<number | null>;
  };
  clock: ClockPort;
  ids: IdGeneratorPort;
}

export type CreateB2BOrderResult =
  | { ok: true; order: B2BOrder }
  | {
      ok: false;
      error:
        | "OrdersPaused"
        | "MerchantInactiveOrMissing"
        | "InvalidInput"
        | "InvalidReadinessSchedule"
        | "PaymentFailed";
      messageAr: string;
      messageEn: string;
    };

export type UpdateReadinessTimeResult =
  | { ok: true }
  | {
      ok: false;
      error: "CannotSelfEditExpectedReadyAt";
      messageAr: string;
      messageEn: string;
    };

export type MarkReadyResult =
  | { ok: true; order: B2BOrder }
  | {
      ok: false;
      error: "NotFoundOrForbidden" | "AlreadyReadyForPickup";
      messageAr: string;
      messageEn: string;
    };

export type GetMerchantOrderViewResult =
  | { ok: true; view: MerchantOrderView }
  | {
      ok: false;
      error: "NotFoundOrForbidden";
      messageAr: string;
      messageEn: string;
    };

/** The fee of one parcel: the fixed zone price, else the merchant's agreement. */
export async function priceParcel(
  deps: Pick<MerchantOrderDeps, "distanceMatrix" | "zonePricing">,
  agreement: MerchantAgreement,
  pickup: Address,
  delivery: Address,
  serviceType: ServiceType,
): Promise<number> {
  const distanceKm = await deps.distanceMatrix.getDistanceKm(pickup, delivery);
  const rawFee = agreement.baseFee + distanceKm * agreement.perKmRate;
  const adjusted = serviceType === "EXPRESS" ? rawFee * agreement.expressMultiplier : rawFee;
  const zoneFee = await deps.zonePricing?.findFixedFee(pickup.area, delivery.area, serviceType);
  return zoneFee ?? Math.round(adjusted * 100) / 100;
}

export type BatchParcel = Pick<CreateB2BOrderInput, "customer" | "recipient" | "parcelBrief" | "parcelValue">;

/**
 * Several parcels from one pickup, paid with one transfer (Story 30). Every
 * parcel is checked and priced first; either all are stored or none.
 */
export async function createB2BBatch(
  deps: MerchantOrderDeps & { saveAll(orders: B2BOrder[]): Promise<void> },
  shared: Omit<CreateB2BOrderInput, keyof BatchParcel>,
  parcels: readonly BatchParcel[],
): Promise<{ ok: true; orders: B2BOrder[] } | Exclude<CreateB2BOrderResult, { ok: true }>> {
  const batchId = deps.ids.nextId("batch");
  const orders: B2BOrder[] = [];
  const collect = {
    ...deps.orders,
    async save(order: B2BOrder) {
      orders.push({ ...order, batchId });
    },
  };
  for (const [index, parcel] of parcels.entries()) {
    const result = await createB2BOrder({ ...deps, orders: collect }, { ...shared, ...parcel });
    if (!result.ok) {
      return { ...result, messageAr: `الطرد رقم ${index + 1}: ${result.messageAr}` };
    }
  }
  await deps.saveAll(orders);
  return { ok: true, orders };
}

/**
 * Creates a B2B merchant order priced according to the merchant's active
 * agreement and gated by electronic payment.
 */
export async function createB2BOrder(
  deps: MerchantOrderDeps,
  input: CreateB2BOrderInput,
): Promise<CreateB2BOrderResult> {
  const intake = await deps.operations.isAcceptingOrders();
  if (!intake.accepting) {
    return {
      ok: false,
      error: "OrdersPaused",
      messageAr: intake.pauseMessageAr,
      messageEn: intake.pauseMessageEn,
    };
  }

  const agreement = await deps.agreements.findActiveByMerchantId(
    input.merchantId,
  );
  if (!agreement || !agreement.isActive) {
    return {
      ok: false,
      error: "MerchantInactiveOrMissing",
      messageAr: "حساب المتجر غير موجود أو غير مفعّل",
      messageEn: "Merchant account is missing or inactive",
    };
  }

  if (
    input.customer.name.trim().length === 0 ||
    input.recipient.name.trim().length === 0 ||
    input.parcelBrief.trim().length === 0
  ) {
    return {
      ok: false,
      error: "InvalidInput",
      messageAr: "يرجى إدخال بيانات الزبون والمستلم ووصف الطرد",
      messageEn: "Customer, recipient, and parcel brief are required",
    };
  }

  const now = deps.clock.now();
  if (
    input.readinessStatus === "NEEDS_PREPARATION" &&
    (!input.expectedReadyAt || input.expectedReadyAt.getTime() <= now.getTime())
  ) {
    return {
      ok: false,
      error: "InvalidReadinessSchedule",
      messageAr: "يرجى تحديد موعد جاهزية مستقبلي للطلب",
      messageEn: "Expected readiness time must be in the future",
    };
  }

  // A store order without a payment method is settled later: Operations set its delivery fee (0 until then).
  const settledLater = !input.paymentMethod;
  const feeAmount = settledLater
    ? 0
    : await priceParcel(deps, agreement, input.pickupAddress, input.recipient.address, input.serviceType);

  const orderId = deps.ids.nextId("b2b");
  const charge = settledLater
    ? null
    : await deps.paymentGateway.charge({
        orderId,
        amount: feeAmount,
        currency: "ILS",
        method: input.paymentMethod!,
      });

  if (charge && !charge.ok) {
    return {
      ok: false,
      error: "PaymentFailed",
      messageAr: "فشلت عملية الدفع الإلكتروني للطلب",
      messageEn: `Electronic payment failed: ${charge.reason}`,
    };
  }

  const order: B2BOrder = {
    orderId,
    trackingNumber: deps.ids.nextTrackingNumber(),
    merchantId: input.merchantId,
    customer: input.customer,
    sender: { name: agreement.merchantName, phone: input.pickupPhone?.trim() ?? "" },
    recipient: input.recipient,
    pickupAddress: input.pickupAddress,
    parcelBrief: input.parcelBrief.trim(),
    parcelValue: input.parcelValue ?? 0,
    serviceType: input.serviceType,
    readinessStatus: input.readinessStatus,
    expectedReadyAt:
      input.readinessStatus === "NEEDS_PREPARATION"
        ? (input.expectedReadyAt ?? null)
        : null,
    readyConfirmedAt:
      input.readinessStatus === "READY_FOR_PICKUP" ? now : null,
    feeAmount,
    feePayer: agreement.feePayer,
    currency: "ILS",
    status: "AWAITING_COURIER_ASSIGNMENT",
    assignedCourier: null,
    receipt:
      charge && charge.ok
        ? {
            transactionId: charge.transactionId,
            amount: feeAmount,
            currency: "ILS",
            method: input.paymentMethod!,
            receiptUrl: sanitizeReceiptUrl(input.receiptUrl),
            paidAt: charge.paidAt,
            status: "PENDING_REVIEW",
          }
        : null,
    createdAt: now,
  };

  await deps.orders.save(order);
  return { ok: true, order };
}

/**
 * Merchants cannot self-edit expected readiness time after order submission (AC 2.2).
 */
export async function merchantUpdateExpectedReadyAt(): Promise<UpdateReadinessTimeResult> {
  return {
    ok: false,
    error: "CannotSelfEditExpectedReadyAt",
    messageAr: "لا يمكن تعديل موعد الجاهزية بعد إرسال الطلب؛ يرجى التواصل مع الإدارة",
    messageEn:
      "Merchants cannot self-edit expected readiness time after submission; contact Admin",
  };
}

/**
 * Transitions a merchant order from NEEDS_PREPARATION to READY_FOR_PICKUP
 * and notifies Admin for courier dispatch (AC 2.3).
 */
export async function markOrderReadyForPickup(
  deps: Pick<MerchantOrderDeps, "orders" | "adminNotify" | "clock">,
  merchantId: string,
  orderId: string,
): Promise<MarkReadyResult> {
  const order = await deps.orders.findById(orderId);
  if (!order || order.merchantId !== merchantId) {
    return {
      ok: false,
      error: "NotFoundOrForbidden",
      messageAr: "الطلب غير موجود أو غير مصرح بالوصول إليه",
      messageEn: "Order not found or access denied",
    };
  }

  if (order.readinessStatus === "READY_FOR_PICKUP") {
    return {
      ok: false,
      error: "AlreadyReadyForPickup",
      messageAr: "تم تأكيد جاهزية الطرد مسبقاً",
      messageEn: "Order is already marked ready for pickup",
    };
  }

  const readyAt = deps.clock.now();
  const updated: B2BOrder = {
    ...order,
    readinessStatus: "READY_FOR_PICKUP",
    readyConfirmedAt: readyAt,
  };

  await deps.orders.save(updated);
  await deps.adminNotify.notifyOrderReadyForPickup({
    orderId: updated.orderId,
    trackingNumber: updated.trackingNumber,
    merchantId: updated.merchantId,
    readyAt,
  });

  return { ok: true, order: updated };
}

/**
 * Projects a merchant-scoped order view exposing current status and assigned
 * courier name + phone only, enforcing strict tenant isolation (AC 2.4).
 */
export async function getMerchantOrderView(
  deps: Pick<MerchantOrderDeps, "orders">,
  merchantId: string,
  orderId: string,
): Promise<GetMerchantOrderViewResult> {
  const order = await deps.orders.findById(orderId);
  if (!order || order.merchantId !== merchantId) {
    return {
      ok: false,
      error: "NotFoundOrForbidden",
      messageAr: "الطلب غير موجود أو غير مصرح بالوصول إليه",
      messageEn: "Order not found or access denied",
    };
  }

  return {
    ok: true,
    view: {
      orderId: order.orderId,
      trackingNumber: order.trackingNumber,
      status: order.status,
      readinessStatus: order.readinessStatus,
      expectedReadyAt: order.expectedReadyAt,
      feeAmount: order.feeAmount,
      feePayer: order.feePayer,
      assignedCourier: order.assignedCourier,
    },
  };
}
