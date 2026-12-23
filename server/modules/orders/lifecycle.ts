import type {
  Address,
  OrderStatus,
  OrderTimelineEvent,
} from "../../shared/types.ts";

export type DeliveryFailureReason =
  | "RECIPIENT_ABSENT"
  | "PHONE_OFF"
  | "REFUSED_DELIVERY"
  | "WRONG_ADDRESS"
  | "UNREACHABLE";

export type ChangeRequestType = "ADDRESS_EDIT" | "CANCELLATION";

export type ChangeRequestStatus = "PENDING_ADMIN" | "APPROVED" | "REJECTED";

export interface OrderChangeRequest {
  requestId: string;
  orderId: string;
  type: ChangeRequestType;
  requestedBy: "CUSTOMER" | "MERCHANT";
  newPickupAddress?: Address;
  newDeliveryAddress?: Address;
  reason?: string;
  status: ChangeRequestStatus;
  createdAt: Date;
}

export interface LifecycleOrder {
  orderId: string;
  trackingNumber: string;
  ownerId: string;
  status: OrderStatus;
  pickupAddress: Address;
  deliveryAddress: Address;
  assignedCourierId: string | null;
  assignedCourierName: string | null;
  assignedCourierPhone?: string | null;
  assignedCourierRating?: number | null;
  assignedCourierDeliveryCount?: number | null;
  failureReason: DeliveryFailureReason | null;
  retryFeeAmount: number;
  timeline: OrderTimelineEvent[];
  pendingRequest: OrderChangeRequest | null;
}

/**
 * Customer-facing projection (AC 3.4):
 * Exposes chronological timeline and courier display name only.
 */
export interface CustomerOrderView {
  orderId: string;
  trackingNumber: string;
  status: OrderStatus;
  courierDisplayName: string | null;
  timeline: OrderTimelineEvent[];
}

export type TransitionResult =
  | { ok: true; order: LifecycleOrder }
  | {
      ok: false;
      error: "InvalidTransition" | "UnauthorizedActor" | "MissingFailureReason";
      messageAr: string;
      messageEn: string;
    };

export type EditOrCancelResult =
  | { ok: true; mode: "APPLIED_DIRECTLY"; order: LifecycleOrder }
  | {
      ok: true;
      mode: "QUEUED_FOR_ADMIN";
      order: LifecycleOrder;
      request: OrderChangeRequest;
    }
  | {
      ok: false;
      error: "UnauthorizedActor" | "TerminalOrderState" | "PendingRequestExists";
      messageAr: string;
      messageEn: string;
    };

export type AdminRetryDecision =
  | { action: "RETRY"; extraFeeAmount: number }
  | { action: "RETURN_AND_CANCEL" };

const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  CREATED: ["AWAITING_COURIER_ASSIGNMENT", "CANCELLED"],
  AWAITING_COURIER_ASSIGNMENT: ["COURIER_ASSIGNED", "CANCELLED"],
  COURIER_ASSIGNED: ["PARCEL_PICKED_UP", "CANCELLED"],
  // The courier hands the parcel straight to the recipient; "out for delivery" stays for older orders.
  PARCEL_PICKED_UP: ["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  OUT_FOR_DELIVERY: ["DELIVERED", "DELIVERY_FAILED"],
  DELIVERY_FAILED: ["OUT_FOR_DELIVERY", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

const PRE_ASSIGNMENT_STATES: readonly OrderStatus[] = [
  "CREATED",
  "AWAITING_COURIER_ASSIGNMENT",
];

const TERMINAL_STATES: readonly OrderStatus[] = ["DELIVERED", "CANCELLED"];

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

function validateMutationAccess(
  order: LifecycleOrder,
  actorId: string,
):
  | { ok: true }
  | {
      ok: false;
      error: "UnauthorizedActor" | "TerminalOrderState" | "PendingRequestExists";
      messageAr: string;
      messageEn: string;
    } {
  if (order.ownerId !== actorId) {
    return {
      ok: false,
      error: "UnauthorizedActor",
      messageAr: "غير مصرح بتعديل أو إلغاء هذا الطلب",
      messageEn: "Actor is not authorized to modify this order",
    };
  }
  if (TERMINAL_STATES.includes(order.status)) {
    return {
      ok: false,
      error: "TerminalOrderState",
      messageAr: "لا يمكن تعديل أو إلغاء طلب منتهٍ",
      messageEn: "Order is already in a terminal state",
    };
  }
  if (order.pendingRequest && order.pendingRequest.status === "PENDING_ADMIN") {
    return {
      ok: false,
      error: "PendingRequestExists",
      messageAr: "يوجد طلب تعديل أو إلغاء قيد المراجعة بالفعل",
      messageEn: "An open change or cancellation request is already pending",
    };
  }
  return { ok: true };
}

/**
 * Edits pickup/delivery addresses directly before courier assignment,
 * or queues an Admin approval request once a courier is assigned (AC 3.1, AC 3.2).
 */
export function editOrderAddresses(
  order: LifecycleOrder,
  actorId: string,
  role: "CUSTOMER" | "MERCHANT",
  updates: { pickupAddress?: Address; deliveryAddress?: Address },
  now: Date,
  requestId: string,
): EditOrCancelResult {
  const guard = validateMutationAccess(order, actorId);
  if (!guard.ok) return guard;

  if (PRE_ASSIGNMENT_STATES.includes(order.status)) {
    return {
      ok: true,
      mode: "APPLIED_DIRECTLY",
      order: {
        ...order,
        pickupAddress: updates.pickupAddress ?? order.pickupAddress,
        deliveryAddress: updates.deliveryAddress ?? order.deliveryAddress,
      },
    };
  }

  const request: OrderChangeRequest = {
    requestId,
    orderId: order.orderId,
    type: "ADDRESS_EDIT",
    requestedBy: role,
    newPickupAddress: updates.pickupAddress,
    newDeliveryAddress: updates.deliveryAddress,
    status: "PENDING_ADMIN",
    createdAt: now,
  };

  return {
    ok: true,
    mode: "QUEUED_FOR_ADMIN",
    order: { ...order, pendingRequest: request },
    request,
  };
}

/**
 * Cancels an order directly before courier assignment, or queues a
 * cancellation request for Admin approval after assignment (AC 3.1, AC 3.2).
 */
export function requestOrCancelOrder(
  order: LifecycleOrder,
  actorId: string,
  role: "CUSTOMER" | "MERCHANT",
  reason: string,
  now: Date,
  requestId: string,
): EditOrCancelResult {
  const guard = validateMutationAccess(order, actorId);
  if (!guard.ok) return guard;

  if (PRE_ASSIGNMENT_STATES.includes(order.status)) {
    return {
      ok: true,
      mode: "APPLIED_DIRECTLY",
      order: {
        ...order,
        status: "CANCELLED",
        timeline: [...order.timeline, { status: "CANCELLED", occurredAt: now, note: reason }],
      },
    };
  }

  const request: OrderChangeRequest = {
    requestId,
    orderId: order.orderId,
    type: "CANCELLATION",
    requestedBy: role,
    reason,
    status: "PENDING_ADMIN",
    createdAt: now,
  };

  return {
    ok: true,
    mode: "QUEUED_FOR_ADMIN",
    order: { ...order, pendingRequest: request },
    request,
  };
}

/**
 * Records a structured delivery failure by the assigned courier (AC 3.3).
 */
export function recordDeliveryFailure(
  order: LifecycleOrder,
  courierId: string,
  reason: DeliveryFailureReason | null | undefined,
  now: Date,
): TransitionResult {
  if (order.assignedCourierId !== courierId) {
    return {
      ok: false,
      error: "UnauthorizedActor",
      messageAr: "المندوب غير مخوّل لتحديث هذا الطلب",
      messageEn: "Courier is not assigned to this order",
    };
  }
  if (!reason) {
    return {
      ok: false,
      error: "MissingFailureReason",
      messageAr: "يجب تحديد سبب تعذّر التسليم",
      messageEn: "A structured delivery failure reason is required",
    };
  }
  if (!canTransition(order.status, "DELIVERY_FAILED")) {
    return {
      ok: false,
      error: "InvalidTransition",
      messageAr: "انتقال الحالة غير صالح",
      messageEn: `Cannot transition from ${order.status} to DELIVERY_FAILED`,
    };
  }

  return {
    ok: true,
    order: {
      ...order,
      status: "DELIVERY_FAILED",
      failureReason: reason,
      timeline: [
        ...order.timeline,
        { status: "DELIVERY_FAILED", occurredAt: now, note: reason },
      ],
    },
  };
}

/**
 * Resolves a failed delivery via Admin decision: free/paid retry or return-to-sender (AC 3.3).
 */
export function resolveDeliveryFailureByAdmin(
  order: LifecycleOrder,
  decision: AdminRetryDecision,
  now: Date,
): TransitionResult {
  const nextStatus: OrderStatus =
    decision.action === "RETRY" ? "OUT_FOR_DELIVERY" : "CANCELLED";

  if (!canTransition(order.status, nextStatus)) {
    return {
      ok: false,
      error: "InvalidTransition",
      messageAr: "لا يمكن تنفيذ القرار في الحالة الحالية للطلب",
      messageEn: `Cannot transition from ${order.status} to ${nextStatus}`,
    };
  }

  return {
    ok: true,
    order: {
      ...order,
      status: nextStatus,
      retryFeeAmount:
        decision.action === "RETRY"
          ? Math.max(0, decision.extraFeeAmount)
          : order.retryFeeAmount,
      timeline: [...order.timeline, { status: nextStatus, occurredAt: now }],
    },
  };
}

/**
 * Projects a customer-safe view exposing chronological timeline and
 * courier display name only (stripping phone, rating, delivery count) (AC 3.4).
 */
export function toCustomerOrderView(order: LifecycleOrder): CustomerOrderView {
  return {
    orderId: order.orderId,
    trackingNumber: order.trackingNumber,
    status: order.status,
    courierDisplayName: order.assignedCourierName,
    timeline: [...order.timeline],
  };
}
