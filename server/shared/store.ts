import { randomInt, randomUUID } from "node:crypto";
import type { Address, B2COrder, GazaGovernorate, ServiceType } from "./types.ts";
import { resolveZoneDistance, resolveZoneFee } from "../modules/pricing/zone-fee.ts";
import type { B2BOrder, MerchantAgreement } from "../modules/merchants/types.ts";
import type {
  CourierAccount,
  CourierOrderRecord,
  LeaveOrShiftRequest,
  MaintenanceReport,
} from "../modules/dispatch/types.ts";
import type { AuditLogEntry } from "../modules/iam/rbac-audit.ts";
import type { Complaint } from "../modules/support/complaints-and-notify.ts";
import { evaluateIntakeState } from "../modules/operations/intake-window.ts";

export const nextId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, "")}`;

// No 0/O or 1/I so a number can be read aloud.
const TRACKING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const nextTracking = () =>
  `BTK-${Array.from({ length: 8 }, () => TRACKING_ALPHABET[randomInt(TRACKING_ALPHABET.length)]).join("")}`;

const now = new Date("2026-11-30T10:00:00Z");

export const makeAddress = (
  governorate: GazaGovernorate,
  area: string,
  details: string,
): Address => ({
  governorate,
  city: governorate === "GAZA" ? "غزة" : governorate,
  area,
  neighborhood: area,
  details,
});

export const operationsState = {
  acceptingOrders: true,
  pauseMessageAr: "تم إيقاف استقبال الطلبات مؤقتاً للصيانة",
  blackoutEnabled: false,
  blackoutStart: "22:00",
  blackoutEnd: "08:00",
  // Demo value for the in-memory mode only; the database has no built-in percentage.
  driverCommissionPct: 75 as number | null,
  pricingRule: {
    baseFee: 10,
    perKmRate: 2,
    expressMultiplier: 1.5,
    minFee: 10,
  },
  paymentSettings: {
    paymentBeneficiary: "",
    bankName: "",
    bankAccountNumber: "",
    walletName: "",
    walletNumber: "",
    supportPhone: "",
    paymentNoteAr: "يرجى التحويل وإرفاق رقم التتبع في ملاحظات الحوالة عند الدفع",
    paymentQr: "",
    bankTransferEnabled: true,
    eWalletEnabled: true,
  },
};

export const couriers: CourierAccount[] = [
  {
    courierId: "drv_1",
    name: "أحمد خالد",
    phone: "0500000003",
    zone: "غزة",
    vehicleType: "CAR",
    maxWeightKg: 100,
    isActive: true,
    isAvailable: true,
  },
  {
    courierId: "drv_2",
    name: "خالد يوسف",
    phone: "0599777666",
    zone: "خانيونس",
    vehicleType: "VAN",
    maxWeightKg: 350,
    isActive: true,
    isAvailable: true,
  },
];

export const merchantAgreement: MerchantAgreement = {
  merchantId: "merch_1",
  merchantName: "متجر العائلة",
  baseFee: 8,
  perKmRate: 1.5,
  expressMultiplier: 1.5,
  feePayer: "MERCHANT",
  isActive: true,
};

export const b2cOrders: B2COrder[] = [
  {
    orderId: "ord_10258",
    trackingNumber: "BTK-2026-10258",
    customerId: "cust_1",
    isGuest: false,
    sender: {
      name: "محمد أحمد",
      phone: "0599111222",
      address: makeAddress("GAZA", "الرمال", "شارع عمر المختار"),
    },
    recipient: {
      name: "سامي محمود",
      phone: "0599333444",
      address: makeAddress("GAZA", "تل الهوا", "قرب الجامعة"),
    },
    parcelBrief: "مستندات وكتب",
    serviceType: "STANDARD",
    scheduleType: "IMMEDIATE",
    scheduledAt: null,
    quote: {
      quoteId: "qt_10258",
      distanceKm: 5,
      feeAmount: 20,
      currency: "ILS",
      serviceType: "STANDARD",
      calculatedAt: now,
    },
    status: "OUT_FOR_DELIVERY",
    assignedCourierName: "أحمد خالد",
    receipt: {
      transactionId: "tx_10258",
      amount: 20,
      currency: "ILS",
      method: "BANK_CARD",
      paidAt: now,
    },
    timeline: [
      { status: "CREATED", occurredAt: now },
      { status: "AWAITING_COURIER_ASSIGNMENT", occurredAt: now },
      { status: "COURIER_ASSIGNED", occurredAt: now },
      { status: "PARCEL_PICKED_UP", occurredAt: now },
      { status: "OUT_FOR_DELIVERY", occurredAt: now },
    ],
    createdAt: now,
  },
  {
    orderId: "ord_10259",
    trackingNumber: "BTK-2026-10259",
    customerId: null,
    isGuest: true,
    sender: {
      name: "عمر حسن",
      phone: "0599555111",
      address: makeAddress("GAZA", "الشجاعية", "الشارع العام"),
    },
    recipient: {
      name: "محمود علي",
      phone: "0599666222",
      address: makeAddress("KHAN_YUNIS", "البلد", "وسط البلد"),
    },
    parcelBrief: "طرد أجهزة إلكترونية",
    serviceType: "EXPRESS",
    scheduleType: "IMMEDIATE",
    scheduledAt: null,
    quote: {
      quoteId: "qt_10259",
      distanceKm: 14,
      feeAmount: 57,
      currency: "ILS",
      serviceType: "EXPRESS",
      calculatedAt: now,
    },
    status: "AWAITING_COURIER_ASSIGNMENT",
    assignedCourierName: null,
    receipt: {
      transactionId: "tx_10259",
      amount: 57,
      currency: "ILS",
      method: "E_WALLET",
      paidAt: now,
    },
    timeline: [
      { status: "CREATED", occurredAt: now },
      { status: "AWAITING_COURIER_ASSIGNMENT", occurredAt: now },
    ],
    createdAt: now,
  },
];

export const b2bOrders: B2BOrder[] = [
  {
    orderId: "b2b_10257",
    trackingNumber: "BTK-B2B-10257",
    merchantId: "merch_1",
    customer: { name: "نور علي", phone: "0599222333" },
    recipient: {
      name: "نور علي",
      phone: "0599222333",
      address: makeAddress("GAZA", "النصر", "شارع النصر"),
    },
    pickupAddress: makeAddress("GAZA", "الرمال", "متجر العائلة"),
    parcelBrief: "طرد ملابس",
    serviceType: "STANDARD",
    readinessStatus: "READY_FOR_PICKUP",
    expectedReadyAt: null,
    readyConfirmedAt: now,
    feeAmount: 15.5,
    feePayer: "MERCHANT",
    currency: "ILS",
    status: "COURIER_ASSIGNED",
    assignedCourier: { name: "خالد يوسف", phone: "0599777666" },
    receipt: {
      transactionId: "tx_b2b_10257",
      amount: 15.5,
      currency: "ILS",
      method: "BANK_CARD",
      paidAt: now,
    },
    createdAt: now,
  },
];

export const courierOrders: CourierOrderRecord[] = [
  {
    orderId: "ord_10258",
    trackingNumber: "BTK-2026-10258",
    assignedCourierId: "drv_1",
    status: "OUT_FOR_DELIVERY",
    pickupAddress: makeAddress("GAZA", "الرمال", "شارع عمر المختار"),
    deliveryAddress: makeAddress("GAZA", "تل الهوا", "قرب الجامعة"),
    recipientName: "سامي محمود",
    recipientPhone: "0599333444",
    parcelBrief: "مستندات وكتب",
    feeAmount: 20,
    paymentMethod: "BANK_CARD",
    courierRating: null,
  },
];

export const auditEntries: AuditLogEntry[] = [
  {
    entryId: "aud_1001",
    actorId: "staff_ops",
    actionType: "DISPATCH_ASSIGN_COURIER",
    targetEntityId: "ord_10258",
    beforeState: { assignedCourierId: null },
    afterState: { assignedCourierId: "drv_1" },
    occurredAt: now,
  },
];

export const complaints = new Map<string, Complaint>();
export const processedIdempotency = new Set<string>();
/** Delivery photos of the in-memory mode, by order id (Story 33). */
export const deliveryProofs = new Map<string, string>();
export const maintenanceReports: MaintenanceReport[] = [];
export const leaveRequests: LeaveOrShiftRequest[] = [];
export const merchantChats: Array<{
  id: string;
  merchantId: string;
  sender: "MERCHANT" | "ADMIN";
  text: string;
  attachment?: string | null;
  at: Date;
}> = [
  { id: "chat_1", merchantId: "merch_1", sender: "MERCHANT", text: "مرحباً، طلب رقم #BTK-B2B-10257 جاهز للاستلام.", at: now },
];
export const ratings: Array<{
  orderId: string;
  stars: number;
  courierStars: number | null;
  comment: string;
  at: Date;
}> = [];

const defaultZones: ReadonlyArray<readonly [string, GazaGovernorate]> = [
  ["الرمال", "GAZA"],
  ["تل الهوا", "GAZA"],
  ["الشيخ رضوان", "GAZA"],
  ["شمال غزة — جباليا", "NORTH_GAZA"],
  ["الوسطى — دير البلح", "MIDDLE_AREA"],
  ["خانيونس — البلد", "KHAN_YUNIS"],
  ["رفح — وسط البلد", "RAFAH"],
];

/** In-memory zones and pair prices used when no database is configured. */
export const serviceZones: Array<{
  id: string;
  name: string;
  governorate: GazaGovernorate;
  isActive: boolean;
  deliveryFee: number | null;
}> = defaultZones.map(([name, governorate], index) => ({
  id: `z${index + 1}`,
  name,
  governorate,
  isActive: true,
  deliveryFee: null,
}));

export const zonePairRules: Array<{
  id: string;
  fromZone: string;
  toZone: string;
  fixedFee: number;
  expressFee: number | null;
  distanceKm: number | null;
}> = [];

export const sortingHubs: Array<{
  id: string;
  name: string;
  governorate: GazaGovernorate;
  address: string;
  contactName: string;
  phone: string;
  isActive: boolean;
}> = [
  { id: "hub_1", name: "غزة", governorate: "GAZA", address: "", contactName: "", phone: "", isActive: true },
  { id: "hub_2", name: "خانيونس", governorate: "KHAN_YUNIS", address: "", contactName: "", phone: "", isActive: true },
  { id: "hub_3", name: "الوسطى", governorate: "MIDDLE_AREA", address: "", contactName: "", phone: "", isActive: true },
];

export const sharedPorts = {
  operations: {
    async isAcceptingOrders() {
      return evaluateIntakeState(operationsState);
    },
  },
  // Prices come from zones (Story 11); distance never changes the fee.
  distanceMatrix: {
    async getDistanceKm() {
      return 0;
    },
  },
  zonePricing: {
    async findFixedFee(from: string, to: string, serviceType: ServiceType) {
      return resolveZoneFee(serviceZones, zonePairRules, from, to, serviceType);
    },
    async findPairDistanceKm(from: string, to: string) {
      return resolveZoneDistance(zonePairRules, from, to);
    },
  },
  pricingRules: {
    async getActiveB2CRule() {
      return operationsState.pricingRule;
    },
  },
  paymentGateway: {
    async charge(req: { orderId: string }) {
      return {
        ok: true as const,
        transactionId: `tx_${req.orderId}`,
        paidAt: new Date(),
      };
    },
  },
  clock: { now: () => new Date() },
  ids: { nextId, nextTrackingNumber: nextTracking },
};
