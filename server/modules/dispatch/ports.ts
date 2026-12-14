import type {
  CourierAccount,
  CourierOrderRecord,
  LeaveOrShiftRequest,
  MaintenanceReport,
} from "./types.ts";

export interface CourierRepository {
  findById(courierId: string): Promise<CourierAccount | null>;
}

export interface CourierTaskRepository {
  findByCourierId(courierId: string): Promise<CourierOrderRecord[]>;
  findOrderById(orderId: string): Promise<CourierOrderRecord | null>;
  /** Resolves to false when the order is no longer in `fromStatus`. */
  saveOrder(
    order: CourierOrderRecord,
    fromStatus?: CourierOrderRecord["status"],
  ): Promise<boolean | void>;
}

export interface IdempotencyStorePort {
  hasProcessed(idempotencyKey: string): Promise<boolean>;
  markProcessed(idempotencyKey: string): Promise<void>;
}

export interface CourierRequestRepository {
  saveMaintenanceReport(report: MaintenanceReport): Promise<void>;
  saveLeaveOrShiftRequest(request: LeaveOrShiftRequest): Promise<void>;
}

export interface DispatchAdminAlertPort {
  notifyMaintenanceReport(report: MaintenanceReport): Promise<void>;
  notifyLeaveOrShiftRequest(request: LeaveOrShiftRequest): Promise<void>;
}
