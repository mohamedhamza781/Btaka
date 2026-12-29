import type { Address, OrderStatus } from "../../shared/types.ts";

export type VehicleType = "BICYCLE" | "ELECTRIC_BIKE" | "CAR" | "VAN" | "PICKUP_TRUCK";

export interface CourierAccount {
  courierId: string;
  name: string;
  phone: string;
  zone: string;
  vehicleType: VehicleType;
  maxWeightKg: number;
  isActive: boolean;
  isAvailable: boolean;
}

export interface CourierOrderRecord {
  orderId: string;
  trackingNumber: string;
  assignedCourierId: string | null;
  status: OrderStatus;
  pickupAddress: Address;
  deliveryAddress: Address;
  recipientName: string;
  recipientPhone: string;
  parcelBrief: string;
  feeAmount: number;
  paymentMethod: string;
  courierRating?: number | null;
}

/**
 * Projection for Courier PWA (AC 4.1):
 * Active tasks only; omits fees, payment details, ratings, and completed history.
 */
export interface CourierTaskView {
  orderId: string;
  trackingNumber: string;
  status: "COURIER_ASSIGNED" | "PARCEL_PICKED_UP" | "OUT_FOR_DELIVERY";
  pickupAddress: Address;
  deliveryAddress: Address;
  recipientName: string;
  recipientPhone: string;
  parcelBrief: string;
}

export type CourierActionStatus =
  | "PARCEL_PICKED_UP"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED";

export interface OfflineMutation {
  idempotencyKey: string;
  orderId: string;
  targetStatus: CourierActionStatus;
  clientTimestamp: Date;
}

export type SyncItemOutcome =
  | { idempotencyKey: string; orderId: string; status: "APPLIED"; newOrderStatus: OrderStatus }
  | { idempotencyKey: string; orderId: string; status: "IDEMPOTENT_REPLAY" }
  | { idempotencyKey: string; orderId: string; status: "CONFLICT"; reason: string };

export interface MaintenanceReport {
  reportId: string;
  courierId: string;
  description: string;
  status: "NEW" | "IN_PROGRESS" | "COMPLETED";
  createdAt: Date;
}

export interface LeaveOrShiftRequest {
  requestId: string;
  courierId: string;
  requestType: "LEAVE" | "SHIFT_CHANGE";
  details: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  adminNote: string | null;
  createdAt: Date;
}
