import type { ElectronicPaymentMethod } from "../../shared/types.ts";

export interface ChargeRequest {
  orderId: string;
  amount: number;
  currency: "ILS";
  method: ElectronicPaymentMethod;
}

export type ChargeResult =
  | { ok: true; transactionId: string; paidAt: Date }
  | {
      ok: false;
      error: "PaymentDeclined" | "GatewayTimeout" | "PaymentCancelled";
      reason: string;
    };

/**
 * Hexagonal Output Port for electronic payment gateways (cards, e-wallets).
 * Cash on Delivery (COD) is intentionally unsupported in MVP v1.
 */
export interface PaymentGatewayPort {
  charge(request: ChargeRequest): Promise<ChargeResult>;
}
