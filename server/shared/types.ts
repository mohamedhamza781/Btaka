/**
 * Core domain types for Batka (بتكه) parcel delivery platform.
 */

import type { PaymentStatus } from "../modules/payments/review.ts";

export type GazaGovernorate =
  | "NORTH_GAZA"
  | "GAZA"
  | "MIDDLE_AREA"
  | "KHAN_YUNIS"
  | "RAFAH";

export type OrderStatus =
  | "CREATED"
  | "AWAITING_COURIER_ASSIGNMENT"
  | "COURIER_ASSIGNED"
  | "PARCEL_PICKED_UP"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "DELIVERY_FAILED"
  | "CANCELLED";

export type ServiceType = "STANDARD" | "EXPRESS";

export type ScheduleType = "IMMEDIATE" | "SCHEDULED";

export type ElectronicPaymentMethod = "BANK_CARD" | "E_WALLET";

export type { PaymentStatus };

export interface Address {
  governorate: GazaGovernorate;
  city: string;
  area: string;
  neighborhood: string;
  details: string;
}

export interface ContactParty {
  name: string;
  phone: string;
  address: Address;
}

export interface PricingQuote {
  quoteId: string;
  distanceKm: number;
  feeAmount: number;
  currency: "ILS";
  serviceType: ServiceType;
  calculatedAt: Date;
  /** Set when an admin flat zone fee replaced the distance price. */
  fixedZonePricing?: boolean;
  /** Set when a discount code lowered the fee; feeAmount is then the amount to pay (Story 37). */
  discountCode?: string;
  discountAmount?: number;
  originalFee?: number;
}

export interface OrderTimelineEvent {
  status: OrderStatus;
  occurredAt: Date;
  note?: string;
}

export interface PaymentReceipt {
  transactionId: string;
  amount: number;
  currency: "ILS";
  method: ElectronicPaymentMethod;
  receiptUrl?: string | null;
  paidAt: Date;
  /** Manual review state of the transfer (Story 10). */
  status?: PaymentStatus;
}

export interface B2COrder {
  orderId: string;
  trackingNumber: string;
  customerId: string | null;
  isGuest: boolean;
  sender: ContactParty;
  recipient: ContactParty;
  parcelBrief: string;
  serviceType: ServiceType;
  scheduleType: ScheduleType;
  scheduledAt: Date | null;
  quote: PricingQuote;
  status: OrderStatus;
  assignedCourierName: string | null;
  assignedCourierPhone?: string | null;
  assignedCourierAvatar?: string | null;
  assignedCourierVehicle?: string | null;
  /** Sorting-centre stage of a non-urgent order; null for orders delivered directly. */
  sortingStage?: string | null;
  receipt: PaymentReceipt | null;
  /** Delivery time Operations set when approving or assigning (Story 16). */
  etaMinutes?: number | null;
  etaSetAt?: Date | null;
  timeline: OrderTimelineEvent[];
  createdAt: Date;
}
