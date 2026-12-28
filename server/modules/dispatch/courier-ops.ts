import { canTransition } from "../orders/lifecycle.ts";
import type { ClockPort, IdGeneratorPort } from "../orders/ports.ts";
import type {
  CourierRepository,
  CourierRequestRepository,
  CourierTaskRepository,
  DispatchAdminAlertPort,
  IdempotencyStorePort,
} from "./ports.ts";
import type {
  CourierOrderRecord,
  CourierTaskView,
  LeaveOrShiftRequest,
  MaintenanceReport,
  OfflineMutation,
  SyncItemOutcome,
} from "./types.ts";

export interface CourierOpsDeps {
  couriers: CourierRepository;
  tasks: CourierTaskRepository;
  idempotency: IdempotencyStorePort;
  requests: CourierRequestRepository;
  adminAlert: DispatchAdminAlertPort;
  clock: ClockPort;
  ids: IdGeneratorPort;
}

export type GetActiveTasksResult =
  | { ok: true; tasks: CourierTaskView[] }
  | {
      ok: false;
      error: "CourierInactiveOrMissing";
      messageAr: string;
      messageEn: string;
    };

export type SyncOfflineResult =
  | { ok: true; outcomes: SyncItemOutcome[] }
  | {
      ok: false;
      error: "CourierInactiveOrMissing" | "BatchLimitExceeded";
      messageAr: string;
      messageEn: string;
    };

export type SubmitCourierRequestResult<T> =
  | { ok: true; record: T }
  | {
      ok: false;
      error: "CourierInactiveOrMissing" | "InvalidDescription";
      messageAr: string;
      messageEn: string;
    };

const MAX_OFFLINE_SYNC_BATCH = 50;

function isActiveTaskStatus(
  status: CourierOrderRecord["status"],
): status is CourierTaskView["status"] {
  return (
    status === "COURIER_ASSIGNED" ||
    status === "PARCEL_PICKED_UP" ||
    status === "OUT_FOR_DELIVERY"
  );
}

async function requireActiveCourier(
  couriers: CourierRepository,
  courierId: string,
): Promise<boolean> {
  const courier = await couriers.findById(courierId);
  return Boolean(courier && courier.isActive);
}

/**
 * Returns only currently assigned active tasks for the courier, stripping
 * fees, payment details, past history, and ratings (AC 4.1).
 */
export async function getActiveCourierTasks(
  deps: Pick<CourierOpsDeps, "couriers" | "tasks">,
  courierId: string,
): Promise<GetActiveTasksResult> {
  if (!(await requireActiveCourier(deps.couriers, courierId))) {
    return {
      ok: false,
      error: "CourierInactiveOrMissing",
      messageAr: "حساب المندوب غير موجود أو غير مفعّل",
      messageEn: "Courier account is missing or deactivated",
    };
  }

  const allAssigned = await deps.tasks.findByCourierId(courierId);
  const activeTasks: CourierTaskView[] = [];
  for (const order of allAssigned) {
    if (!isActiveTaskStatus(order.status)) continue;
    activeTasks.push({
      orderId: order.orderId,
      trackingNumber: order.trackingNumber,
      status: order.status,
      pickupAddress: order.pickupAddress,
      deliveryAddress: order.deliveryAddress,
      recipientName: order.recipientName,
      recipientPhone: order.recipientPhone,
      parcelBrief: order.parcelBrief,
    });
  }

  return { ok: true, tasks: activeTasks };
}

/**
 * Replays queued offline courier status transitions with idempotency keys
 * and FSM conflict detection (AC 4.2).
 */
export async function syncOfflineMutations(
  deps: Pick<CourierOpsDeps, "couriers" | "tasks" | "idempotency">,
  courierId: string,
  mutations: OfflineMutation[],
): Promise<SyncOfflineResult> {
  if (!(await requireActiveCourier(deps.couriers, courierId))) {
    return {
      ok: false,
      error: "CourierInactiveOrMissing",
      messageAr: "حساب المندوب غير موجود أو غير مفعّل",
      messageEn: "Courier account is missing or deactivated",
    };
  }

  if (mutations.length > MAX_OFFLINE_SYNC_BATCH) {
    return {
      ok: false,
      error: "BatchLimitExceeded",
      messageAr: "تم تجاوز الحد الأقصى لعدد العمليات في المزامنة",
      messageEn: `Offline sync batch exceeds max size of ${MAX_OFFLINE_SYNC_BATCH}`,
    };
  }

  const outcomes: SyncItemOutcome[] = [];
  for (const item of mutations) {
    // Keys are chosen by the client, so they are only unique per courier.
    const key = `${courierId}:${item.idempotencyKey}`;
    if (await deps.idempotency.hasProcessed(key)) {
      outcomes.push({
        idempotencyKey: item.idempotencyKey,
        orderId: item.orderId,
        status: "IDEMPOTENT_REPLAY",
      });
      continue;
    }

    const order = await deps.tasks.findOrderById(item.orderId);
    if (!order || order.assignedCourierId !== courierId) {
      outcomes.push({
        idempotencyKey: item.idempotencyKey,
        orderId: item.orderId,
        status: "CONFLICT",
        reason: "Order not found or reassigned",
      });
      continue;
    }

    // A failed delivery is decided by Operations (retry, paid retry or return); a courier cannot reopen it.
    if (order.status === "DELIVERY_FAILED" || !canTransition(order.status, item.targetStatus)) {
      outcomes.push({
        idempotencyKey: item.idempotencyKey,
        orderId: item.orderId,
        status: "CONFLICT",
        reason: `Invalid transition from ${order.status} to ${item.targetStatus}`,
      });
      continue;
    }

    const updated: CourierOrderRecord = {
      ...order,
      status: item.targetStatus,
    };
    if ((await deps.tasks.saveOrder(updated, order.status)) === false) {
      // Another request changed the order first; it may have been this same mutation.
      outcomes.push(
        (await deps.idempotency.hasProcessed(key))
          ? { idempotencyKey: item.idempotencyKey, orderId: item.orderId, status: "IDEMPOTENT_REPLAY" }
          : {
              idempotencyKey: item.idempotencyKey,
              orderId: item.orderId,
              status: "CONFLICT",
              reason: "Order changed by another request",
            },
      );
      continue;
    }
    await deps.idempotency.markProcessed(key);

    outcomes.push({
      idempotencyKey: item.idempotencyKey,
      orderId: item.orderId,
      status: "APPLIED",
      newOrderStatus: item.targetStatus,
    });
  }

  return { ok: true, outcomes };
}

/**
 * Submits a text-based vehicle maintenance report and alerts Admin (AC 4.3).
 */
export async function submitMaintenanceReport(
  deps: Pick<CourierOpsDeps, "couriers" | "requests" | "adminAlert" | "clock" | "ids">,
  courierId: string,
  description: string,
): Promise<SubmitCourierRequestResult<MaintenanceReport>> {
  if (!(await requireActiveCourier(deps.couriers, courierId))) {
    return {
      ok: false,
      error: "CourierInactiveOrMissing",
      messageAr: "حساب المندوب غير موجود أو غير مفعّل",
      messageEn: "Courier account is missing or deactivated",
    };
  }

  if (description.trim().length === 0) {
    return {
      ok: false,
      error: "InvalidDescription",
      messageAr: "يرجى كتابة وصف بلاغ الصيانة",
      messageEn: "Maintenance report description is required",
    };
  }

  const report: MaintenanceReport = {
    reportId: deps.ids.nextId("mnt"),
    courierId,
    description: description.trim(),
    status: "NEW",
    createdAt: deps.clock.now(),
  };

  await deps.requests.saveMaintenanceReport(report);
  await deps.adminAlert.notifyMaintenanceReport(report);
  return { ok: true, record: report };
}

/**
 * Submits a leave or shift-change request and alerts Admin (AC 4.3).
 */
export async function submitLeaveOrShiftRequest(
  deps: Pick<CourierOpsDeps, "couriers" | "requests" | "adminAlert" | "clock" | "ids">,
  courierId: string,
  requestType: "LEAVE" | "SHIFT_CHANGE",
  details: string,
): Promise<SubmitCourierRequestResult<LeaveOrShiftRequest>> {
  if (!(await requireActiveCourier(deps.couriers, courierId))) {
    return {
      ok: false,
      error: "CourierInactiveOrMissing",
      messageAr: "حساب المندوب غير موجود أو غير مفعّل",
      messageEn: "Courier account is missing or deactivated",
    };
  }

  if (details.trim().length === 0) {
    return {
      ok: false,
      error: "InvalidDescription",
      messageAr: "يرجى إدخال تفاصيل طلب الإجازة أو تغيير الدوام",
      messageEn: "Request details are required",
    };
  }

  const request: LeaveOrShiftRequest = {
    requestId: deps.ids.nextId("lv"),
    courierId,
    requestType,
    details: details.trim(),
    status: "PENDING",
    adminNote: null,
    createdAt: deps.clock.now(),
  };

  await deps.requests.saveLeaveOrShiftRequest(request);
  await deps.adminAlert.notifyLeaveOrShiftRequest(request);
  return { ok: true, record: request };
}
