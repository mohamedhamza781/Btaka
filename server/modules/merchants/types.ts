import type {
  Address,
  ElectronicPaymentMethod,
  OrderStatus,
  PaymentReceipt,
  ServiceType,
} from "../../shared/types.ts";

export type ReadinessStatus = "READY_FOR_PICKUP" | "NEEDS_PREPARATION";

export type FeePayer = "MERCHANT" | "CUSTOMER" | "SPLIT";

export interface MerchantAgreement {
  merchantId: string;
  merchantName: string;
  baseFee: number;
  perKmRate: number;
  expressMultiplier: number;
  feePayer: FeePayer;
  /** DELIVERY_ONLY or PARCEL_AND_DELIVERY; stores default to delivery only. */
  settlementMode?: string;
  isActive: boolean;
}

export interface B2BParty {
  name: string;
  phone: string;
  address: Address;
}

export interface B2BOrder {
  orderId: string;
  trackingNumber: string;
  merchantId: string;
  customer: { name: string; phone: string };
  /** The store the courier collects from (Story 30). */
  sender?: { name: string; phone: string };
  recipient: B2BParty;
  pickupAddress: Address;
  parcelBrief: string;
  serviceType: ServiceType;
  readinessStatus: ReadinessStatus;
  expectedReadyAt: Date | null;
  readyConfirmedAt: Date | null;
  feeAmount: number;
  /** Goods price the store entered (0 when none). */
  parcelValue?: number;
  /** Where a returned parcel is on its way back to the store, if Operations tracks one. */
  returnStage?: string | null;
  returnNote?: string | null;
  feePayer: FeePayer;
  currency: "ILS";
  status: OrderStatus;
  assignedCourier: { name: string; phone: string } | null;
  /** Where Operations' review and the assigned courier's answer stand; the store sees its order's stage from these. */
  opsStatus?: string;
  opsNote?: string | null;
  courierAccept?: string;
  /** PENDING while the store waits for Operations to decide on its cancel request. */
  cancelRequest?: string | null;
  failureReason?: string | null;
  /** What the platform asks the store to pay for a returned parcel it had not paid for. */
  returnCharge?: number | null;
  receipt: PaymentReceipt | null;
  /** Set when several parcels were paid with one transfer (Story 30). */
  batchId?: string | null;
  etaMinutes?: number | null;
  etaSetAt?: Date | null;
  createdAt: Date;
}

/**
 * Projection exposed to the Merchant Portal (AC 2.4):
 * current status, readiness, and assigned courier name + phone only (no timeline).
 */
export interface MerchantOrderView {
  orderId: string;
  trackingNumber: string;
  status: OrderStatus;
  readinessStatus: ReadinessStatus;
  expectedReadyAt: Date | null;
  feeAmount: number;
  feePayer: FeePayer;
  assignedCourier: { name: string; phone: string } | null;
}

export interface CreateB2BOrderInput {
  merchantId: string;
  parcelValue?: number;
  customer: { name: string; phone: string };
  recipient: B2BParty;
  pickupAddress: Address;
  parcelBrief: string;
  serviceType: ServiceType;
  readinessStatus: ReadinessStatus;
  expectedReadyAt?: Date | null;
  /** Absent for a store order: the store settles delivery fees with the platform later. */
  paymentMethod?: ElectronicPaymentMethod;
  receiptUrl?: string | null;
  /** The number the courier calls at pickup. */
  pickupPhone?: string;
}
