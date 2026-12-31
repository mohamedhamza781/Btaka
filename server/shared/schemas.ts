import { z } from "zod";
import { isUploadedReceipt } from "../modules/payments/review.ts";
import { DEDUCTION_REASONS, MAX_DEDUCTION } from "../modules/finance/ledger.ts";
import {
  address,
  amount,
  contact,
  contactPhone,
  dateTime,
  governorate,
  id,
  idParams,
  party,
  password,
  phone,
  receiptUrl,
  text,
  time,
} from "./validation.ts";

/**
 * One entry per input-accepting route. Identity fields still sent by the client
 * (courierId, merchantId, customerId, actorId) are accepted and ignored: the
 * session decides identity. Business rules with their own messages stay in the
 * handlers; schemas enforce types, sizes and the set of allowed properties.
 */
const channel = z.enum(["customer", "merchant", "courier", "ops", "admin"]).optional();
const paymentMethod = z.enum(["BANK_CARD", "E_WALLET"]);
const serviceType = z.enum(["STANDARD", "EXPRESS"]);
const role = z.enum(["customer", "merchant", "courier", "admin", "ops"]);
const vehicleType = z.enum(["BICYCLE", "ELECTRIC_BIKE", "CAR", "VAN", "PICKUP_TRUCK"]);
const permissions = z.array(z.string().regex(/^[a-z_]+:[a-z_]+$/)).max(20);
const legacyId = text(80).nullish();
const eta = z.number().int().min(5).max(720); // minutes

export const appSchemas = {
  notifications: { query: z.strictObject({ channel, targetId: text(80).optional() }) },
  login: {
    body: z.strictObject({
      role: text(20).optional(),
      identifier: text(120).optional(),
      password: password.nullish(),
      remember: z.boolean().optional(),
    }),
  },
  merchantRegister: {
    body: z.strictObject({
      name: text(120),
      email: text(120),
      password,
      phone: text(20),
      bankName: text(120).optional(),
      bankAccountNumber: text(80).optional(),
      walletNumber: text(40).optional(),
    }),
  },
  pushSubscribe: {
    body: z.strictObject({
      channel,
      targetId: text(80).optional(),
      endpoint: z.string().max(1000),
      keys: z.strictObject({ p256dh: z.string().max(200), auth: z.string().max(100) }),
    }),
  },
  pushUnsubscribe: { body: z.strictObject({ endpoint: z.string().max(1000) }) },
  sessionCheck: { query: z.strictObject({ role: z.enum(["merchant", "courier", "admin", "ops"]) }) },
  logout: { body: z.strictObject({ role: role.optional() }) },
  complaint: {
    body: z.strictObject({
      customerId: legacyId,
      orderId: id.nullish(),
      message: z.string().max(5000).optional(),
    }),
  },
};

const quoteFields = {
  sender: party,
  recipient: party,
  parcelBrief: text(1000),
  serviceType,
  scheduleType: z.literal("IMMEDIATE"), // scheduling was removed (AC 14.8)
  scheduledAt: z.coerce.date().nullish(),
  discountCode: text(40).optional(),
};

export const b2cSchemas = {
  list: { query: z.strictObject({ customerId: legacyId, phone: phone.optional() }) },
  quote: { body: z.strictObject(quoteFields) },
  create: {
    body: z.strictObject({
      ...quoteFields,
      customerId: legacyId,
      isGuest: z.boolean().optional(),
      paymentMethod,
      receiptUrl,
      requestId: id.optional(),
    }),
  },
  track: { query: z.strictObject({ trackingNumber: text(40).optional(), phone: phone.optional() }) },
  cancel: { params: idParams("orderId") },
  changeAddress: {
    params: idParams("orderId"),
    body: z.strictObject({
      governorate: text(20),
      area: text(120),
      details: text(300),
      pickup: z.strictObject({ governorate: text(20), area: text(120), details: text(300) }).optional(),
    }),
  },
  refundAccount: {
    params: idParams("orderId"),
    body: z.strictObject({ account: text(80).min(3) }),
  },
  rate: {
    params: idParams("orderId"),
    body: z.strictObject({
      stars: amount.optional(),
      courierStars: amount.optional(),
      comment: text(1000).optional(),
    }),
  },
};

export const b2bSchemas = {
  profile: {
    body: z.strictObject({
      // An empty string clears the number; anything else must look like a phone number.
      phone: contactPhone.or(z.literal("")).optional(),
      bankName: text(120).optional(),
      bankAccountNumber: text(80).optional(),
      walletNumber: text(40).optional(),
      addressArea: text(120).optional(),
      addressDetails: text(300).optional(),
    }),
  },
  refundAccount: { params: idParams("orderId"), body: z.strictObject({ account: text(80).min(3) }) },
  list: { query: z.strictObject({ merchantId: legacyId }) },
  create: {
    body: z.strictObject({
      merchantId: legacyId,
      customer: contact,
      recipient: party,
      pickupAddress: address,
      parcelBrief: text(1000),
      serviceType,
      readinessStatus: z.enum(["READY_FOR_PICKUP", "NEEDS_PREPARATION"]),
      expectedReadyAt: dateTime.nullish(),
      paymentMethod: paymentMethod.optional(),
      receiptUrl: receiptUrl.optional(),
      requestId: id.optional(),
      pickupPhone: phone.optional(),
      parcelValue: amount.optional(),
    }),
  },
  createBatch: {
    body: z.strictObject({
      pickupAddress: address,
      serviceType,
      readinessStatus: z.enum(["READY_FOR_PICKUP", "NEEDS_PREPARATION"]),
      expectedReadyAt: dateTime.nullish(),
      paymentMethod,
      receiptUrl,
      requestId: id.optional(),
      pickupPhone: phone.optional(),
      parcels: z
        .array(
          z.strictObject({ customer: contact, recipient: party, parcelBrief: text(1000), parcelValue: amount.optional() }),
        )
        .min(2)
        .max(20),
    }),
  },
  quote: {
    body: z.strictObject({
      pickupAddress: address,
      serviceType,
      deliveries: z.array(address).min(1).max(20),
    }),
  },
  ready: { params: idParams("orderId"), body: z.strictObject({ merchantId: legacyId }) },
  paymentNotice: {
    params: idParams("orderId"),
    body: z.strictObject({ paymentMethod, receiptUrl }),
  },
  cancelRequest: {
    params: idParams("orderId"),
    body: z.strictObject({ reason: text(300).optional() }),
  },
  chat: {
    body: z.strictObject({
      text: text(2000).optional(),
      attachment: z.string().refine((v) => isUploadedReceipt(v)).optional(),
    }),
  },
  chatAttachment: { params: idParams("messageId") },
};

const mutation = z.strictObject({
  idempotencyKey: text(120).min(1),
  orderId: id,
  targetStatus: z.enum(["PARCEL_PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"]),
  clientTimestamp: dateTime.optional(),
});

export const courierSchemas = {
  own: { query: z.strictObject({ courierId: legacyId }) },
  sync: {
    body: z.strictObject({ courierId: legacyId, mutations: z.array(mutation).max(100).optional() }),
  },
  maintenance: {
    body: z.strictObject({ courierId: legacyId, description: text(2000).optional() }),
  },
  leave: {
    body: z.strictObject({
      courierId: legacyId,
      requestType: z.enum(["LEAVE", "SHIFT_CHANGE"]).optional(),
      details: text(2000).optional(),
    }),
  },
  accept: { body: z.strictObject({ courierId: legacyId, orderId: id.optional() }) },
  proof: {
    body: z.strictObject({
      courierId: legacyId,
      orderId: id,
      photo: z.string().refine((v) => isUploadedReceipt(v)),
    }),
  },
  availability: { body: z.strictObject({ courierId: legacyId, isAvailable: z.boolean() }) },
  fail: {
    body: z.strictObject({ courierId: legacyId, orderId: id, reason: text(500).optional() }),
  },
  payout: { body: z.strictObject({ courierId: legacyId, amount: amount.optional() }) },
  avatar: {
    body: z.strictObject({
      courierId: legacyId,
      // A compressed avatar is far below this; anything bigger skipped the compression.
      image: z
        .string()
        .max(90_000)
        .refine((v) => v === "" || /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(v)),
    }),
  },
  bank: {
    body: z.strictObject({
      courierId: legacyId,
      bankName: text(120).optional(),
      bankAccountNumber: text(80).optional(),
      walletNumber: text(40).optional(),
    }),
  },
  handover: {
    body: z.strictObject({ courierId: legacyId, orderId: id }),
  },
  respond: {
    body: z.strictObject({
      courierId: legacyId,
      orderId: id.optional(),
      decision: z.enum(["ACCEPTED", "REJECTED"]),
      reason: text(500).optional(),
    }),
  },
};

export const customerSchemas = {
  // A compressed avatar is far below this; anything bigger skipped the compression.
  avatar: {
    body: z.strictObject({
      image: z
        .string()
        .max(90_000)
        .refine((v) => v === "" || /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(v)),
    }),
  },
  checkPhone: { body: z.strictObject({ phone: phone.optional() }) },
  sendOtp: {
    body: z.strictObject({ phone: phone.optional(), purpose: text(20).optional() }),
  },
  verifyOtp: { body: z.strictObject({ phone: phone.optional(), otp: text(10).optional() }) },
  completeProfile: {
    body: z.strictObject({
      phone: phone.optional(),
      resetToken: text(64).optional(),
      name: text(120).optional(),
      password: password.optional(),
      governorate: governorate.optional(),
      city: text(80).optional(),
      area: text(120).optional(),
      details: text(300).optional(),
    }),
  },
  loginPassword: {
    body: z.strictObject({ phone: phone.optional(), password: password.optional() }),
  },
  resetPassword: {
    body: z.strictObject({
      phone: phone.optional(),
      resetToken: text(64).optional(),
      newPassword: password.optional(),
    }),
  },
  profile: {
    body: z.strictObject({
      phone: phone.optional(),
      name: text(120).optional(),
      governorate: governorate.optional(),
      city: text(80).optional(),
      area: text(120).optional(),
      details: text(300).optional(),
      newPassword: password.optional(),
    }),
  },
  deactivate: { body: z.strictObject({ phone: phone.optional() }) },
};

const shift = { shiftStart: time.optional(), shiftEnd: time.optional() };
const toggle = (key: string) => ({
  params: idParams(key),
  body: z.strictObject({ isActive: z.boolean() }),
});

export const adminSchemas = {
  dispatch: {
    body: z.strictObject({
      orderId: id,
      courierId: id,
      actorId: legacyId,
      driverFee: amount.optional(),
      etaMinutes: eta.optional(),
    }),
  },
  dispatchBroadcast: {
    body: z.strictObject({
      orderId: id,
      driverFee: amount.optional(),
      etaMinutes: eta.optional(),
    }),
  },
  createStaff: {
    body: z.strictObject({
      fullName: text(80).optional(),
      email: text(120).optional(),
      password: password.optional(),
      roleName: text(80).optional(),
      permissions: permissions.optional(),
      ...shift,
    }),
  },
  updateStaff: {
    params: idParams("staffId"),
    body: z.strictObject({
      fullName: text(80).optional(),
      permissions: permissions.optional(),
      isActive: z.boolean().optional(),
      ...shift,
    }),
  },
  refund: {
    body: z.strictObject({
      orderId: id,
      amount,
      status: z.enum(["APPROVED", "REJECTED"]),
    }),
  },
  intake: {
    body: z.strictObject({
      acceptingOrders: z.boolean().optional(),
      pauseMessageAr: text(500).optional(),
      blackoutEnabled: z.boolean().optional(),
      blackoutStart: text(8).optional(),
      blackoutEnd: text(8).optional(),
    }),
  },
  pricing: {
    body: z.strictObject({
      baseFee: amount.optional(),
      perKmRate: amount.optional(),
      driverCommissionPct: amount.pipe(z.number().max(100)).optional(),
    }),
  },
  paymentSettings: {
    body: z.strictObject({
      paymentBeneficiary: text(120).optional(),
      bankName: text(120).optional(),
      bankAccountNumber: text(60).optional(),
      walletName: text(120).optional(),
      walletNumber: text(40).optional(),
      supportPhone: text(40).optional(),
      paymentNoteAr: text(500).optional(),
      bankTransferEnabled: z.boolean().optional(),
      eWalletEnabled: z.boolean().optional(),
      // Empty removes the image; otherwise it must be an uploaded PNG, JPEG or WebP.
      paymentQr: z
        .string()
        // An unchanged QR comes back as the signed storage link it was shown with.
        .refine((v) => v === "" || isUploadedReceipt(v) || /^https:\/\/[a-z0-9]+\.r2\.cloudflarestorage\.com\//.test(v))
        .optional(),
    }),
  },
  complaintReply: {
    params: idParams("complaintId"),
    body: z.strictObject({
      nextStatus: z.enum(["NEW", "IN_PROGRESS", "AWAITING_CUSTOMER", "CLOSED"]).optional(),
      replyMessage: text(5000).optional(),
    }),
  },
  createAd: {
    body: z.strictObject({
      title: text(120).optional(),
      imageData: z.string().max(5_500_000).optional(),
      linkUrl: text(500).nullish(),
      objectPos: text(40).optional(),
    }),
  },
  deleteAd: { params: idParams("adId") },
  createCourier: {
    body: z.strictObject({
      name: text(120).optional(),
      phone: phone.optional(),
      password: password.optional(),
      zone: text(120).optional(),
      vehicleType: vehicleType.optional(),
      maxWeightKg: amount.optional(),
      ...shift,
    }),
  },
  courierActive: toggle("courierId"),
  courierVehicleName: {
    params: idParams("courierId"),
    body: z.strictObject({ vehicleName: text(80) }),
  },
  courierReport: {
    query: z.strictObject({
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
  },
  courierShift: { params: idParams("courierId"), body: z.strictObject(shift) },
  createMerchant: {
    body: z.strictObject({
      name: text(120).optional(),
      email: text(120).optional(),
      password: password.optional(),
      baseFee: amount.optional(),
      perKmRate: amount.optional(),
      feePayer: z.enum(["MERCHANT", "CUSTOMER", "SPLIT"]).optional(),
    }),
  },
  merchantActive: toggle("merchantId"),
  merchantSettlementMode: {
    params: idParams("merchantId"),
    body: z.strictObject({ mode: z.enum(["DELIVERY_ONLY"]) }),
  },
  returnTracking: {
    body: z.strictObject({
      trackingNumber: text(40),
      stage: z.enum(["RETURN_STARTED", "IN_TRANSIT", "RETURNED"]),
      note: text(300).optional(),
    }),
  },
  manualOrder: {
    body: z.strictObject({
      sender: party,
      recipient: party,
      parcelBrief: text(1000),
      serviceType,
      feeAmount: amount.optional(),
      note: text(200).optional(),
    }),
  },
  merchantApproval: {
    params: idParams("merchantId"),
    body: z.strictObject({ approve: z.boolean() }),
  },
  courierMoney: {
    body: z.strictObject({
      courierId: id,
      amount,
      note: text(200).optional(),
      receiptUrl: receiptUrl.nullish(),
    }),
  },
  courierBank: {
    params: idParams("courierId"),
    body: z.strictObject({
      bankName: text(120).optional(),
      bankAccountNumber: text(80).optional(),
      walletNumber: text(40).optional(),
    }),
  },
  merchantMoney: { body: z.strictObject({ merchantId: id, amount, note: text(200).optional() }) },
  olderOrders: { query: z.strictObject({ after: id }) },
  payoutHistory: {
    query: z.strictObject({ partyType: z.enum(["COURIER", "MERCHANT"]), partyId: id }),
  },
  resolveIssue: {
    params: idParams("orderId"),
    body: z.strictObject({
      details: text(500).optional(),
      retryOrder: z.boolean().optional(),
      courier: z.enum(["SAME", "RELEASE"]).optional(),
    }),
  },
  cancelDecision: {
    params: idParams("orderId"),
    body: z.strictObject({ decision: z.enum(["APPROVED", "REJECTED"]) }),
  },
  deliveryFee: {
    params: idParams("orderId"),
    body: z.strictObject({ feeAmount: amount }),
  },
  staffCancel: {
    params: idParams("orderId"),
    body: z.strictObject({ deduction: amount.optional(), note: text(500).optional() }),
  },
  refundDecision: {
    params: idParams("refundId"),
    body: z.strictObject({ status: z.enum(["APPROVED", "REJECTED"]), amount: amount.optional(), courierFee: amount.optional() }),
  },
  orderOnly: { params: idParams("orderId") },
  refundTransfer: {
    params: idParams("refundId"),
    body: z.strictObject({ receiptUrl: receiptUrl.nullish(), note: text(200).optional() }),
  },
  customerSms: { body: z.strictObject({ customerIds: z.array(id).min(1).max(1000), message: text(450).min(1) }) },
  merchantDues: { query: z.strictObject({ merchantId: id.optional(), party: z.enum(["ALL", "B2B", "B2C"]).optional() }) },
  returnToSender: {
    params: idParams("orderId"),
    /** What Operations keep of the delivery fee for the trip; the rest is refunded. */
    body: z.strictObject({ deduction: amount.optional(), courierFee: amount.optional() }),
  },
  returnCourierFee: { params: idParams("orderId"), body: z.strictObject({ courierFee: amount }) },
  courierDeduction: {
    params: idParams("orderId"),
    body: z.strictObject({
      reason: z.enum(DEDUCTION_REASONS),
      amount: amount.pipe(z.number().gt(0).max(MAX_DEDUCTION)),
      note: text(300).min(3),
    }),
  },
  voidDeduction: { params: z.strictObject({ orderId: id, deductionId: id }) },
  courierDeductions: { params: idParams("courierId") },
  createDiscount: {
    body: z
      .strictObject({
        code: z.string().trim().regex(/^[A-Za-z0-9_-]{3,30}$/),
        kind: z.enum(["PERCENT", "FIXED"]),
        value: amount.pipe(z.number().gt(0)),
        maxDiscount: amount.nullish(),
        minFee: amount.nullish(),
        expiresAt: dateTime.nullish(),
        maxUses: z.number().int().min(1).max(1_000_000).nullish(),
        perCustomerLimit: z.number().int().min(1).max(1000).optional(),
        note: text(200).optional(),
      })
      .refine((v) => v.kind === "FIXED" || v.value <= 100),
  },
  discountActive: {
    params: idParams("discountId"),
    body: z.strictObject({ isActive: z.boolean() }),
  },
  courierRequestDecision: {
    params: idParams("requestId"),
    body: z.strictObject({ status: z.enum(["APPROVED", "REJECTED", "COMPLETED"]) }),
  },
  courierProfile: { params: idParams("courierId") },
  courierPerformance: {
    query: z.strictObject({
      period: z.enum(["day", "month", "year"]),
      date: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/),
    }),
  },
  orderStage: {
    params: idParams("orderId"),
    body: z.strictObject({
      stage: z.enum(["PARCEL_PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED", "DELIVERY_FAILED"]),
      note: text(500).optional(),
    }),
  },
  opsDecision: {
    params: idParams("orderId"),
    body: z.strictObject({
      decision: z.enum(["APPROVED", "REJECTED"]),
      note: text(500).optional(),
      etaMinutes: eta.optional(),
    }),
  },
  createZone: {
    body: z.strictObject({
      name: text(120).optional(),
      governorate: governorate.optional(),
      deliveryFee: amount.nullish(),
    }),
  },
  updateZone: {
    params: idParams("zoneId"),
    body: z.strictObject({ isActive: z.boolean().optional(), deliveryFee: amount.nullish() }),
  },
  returnCharge: { params: idParams("orderId"), body: z.strictObject({ amount: amount.pipe(z.number().gt(0)) }) },
  paymentDecision: {
    params: idParams("orderId"),
    body: z.strictObject({
      decision: z.enum(["CONFIRMED", "REJECTED"]),
      note: text(500).optional(),
    }),
  },
  deleteZone: { params: idParams("zoneId") },
  zonePricing: {
    body: z.strictObject({
      fromZone: text(120).optional(),
      toZone: text(120).optional(),
      fixedFee: amount.optional(),
      expressFee: amount.nullish(),
      distanceKm: amount.nullish(),
    }),
  },
  merchantReply: {
    params: idParams("merchantId"),
    body: z.strictObject({ text: text(2000).min(1) }),
  },
  messageAttachment: { params: idParams("messageId") },
  deleteZonePricing: { params: idParams("ruleId") },
  updateOrderAddress: {
    params: idParams("orderId"),
    body: z.strictObject({
      pickupArea: text(120).min(1).optional(),
      pickupDetails: text(300).optional(),
      deliveryArea: text(120).min(1).optional(),
      deliveryDetails: text(300).optional(),
      feeOverride: amount.nullish(),
    }),
  },
  courierRejectDecision: {
    params: idParams("orderId"),
    body: z.strictObject({
      decision: z.enum(["APPROVED", "REJECTED"]),
      note: text(500).optional(),
    }),
  },
  sortingStage: {
    body: z.strictObject({
      orderIds: z.array(id).min(1).max(100),
      stage: z.enum(["PICKUP_FOR_SORTING", "IN_SORTING_CENTER", "SORTED_FOR_DELIVERY"]),
      courierId: id.optional(),
      hubName: text(120).optional(),
      /** What the courier earns for these orders, set by Operations. */
      driverFee: amount.optional(),
      /** Pay the courier the saved commission share instead of a typed fee. */
      useCommission: z.boolean().optional(),
      /** Address of the sorting point the courier goes to or collects from. */
      sortingAddress: text(300).optional(),
      /** Requests sent together for one courier carry the same id, so the courier gets one request. */
      batchId: text(64).optional(),
      /** False when more requests of the same batch follow, so the courier is alerted once for the whole batch. */
      notify: z.boolean().optional(),
      /** How many orders the whole batch holds, used in the one alert the courier gets. */
      batchCount: z.number().int().min(1).max(500).optional(),
    }),
  },
  createSortingHub: {
    body: z.strictObject({
      name: text(120).min(1),
      governorate: governorate.optional(),
      address: text(300).optional(),
      contactName: text(120).optional(),
      phone: contactPhone.or(z.literal("")).optional(),
    }),
  },
  updateSortingHub: {
    params: idParams("hubId"),
    body: z.strictObject({
      governorate: governorate.optional(),
      address: text(300).optional(),
      contactName: text(120).optional(),
      phone: contactPhone.or(z.literal("")).optional(),
    }),
  },
  deleteSortingHub: { params: idParams("hubId") },
};
