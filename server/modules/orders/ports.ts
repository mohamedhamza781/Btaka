import type { B2COrder } from "../../shared/types.ts";

export interface OrderRepository {
  save(order: B2COrder): Promise<void>;
  findByTrackingNumber(trackingNumber: string): Promise<B2COrder | null>;
}

export type AcceptingOrdersState =
  | { accepting: true }
  | { accepting: false; pauseMessageAr: string; pauseMessageEn: string };

export interface OperationsControlPort {
  isAcceptingOrders(): Promise<AcceptingOrdersState>;
}

export interface ClockPort {
  now(): Date;
}

export interface IdGeneratorPort {
  nextId(prefix: string): string;
  nextTrackingNumber(): string;
}
