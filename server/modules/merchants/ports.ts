import type { B2BOrder, MerchantAgreement } from "./types.ts";

export interface MerchantAgreementPort {
  findActiveByMerchantId(merchantId: string): Promise<MerchantAgreement | null>;
}

export interface B2BOrderRepository {
  save(order: B2BOrder): Promise<void>;
  findById(orderId: string): Promise<B2BOrder | null>;
}

export interface AdminNotificationPort {
  notifyOrderReadyForPickup(payload: {
    orderId: string;
    trackingNumber: string;
    merchantId: string;
    readyAt: Date;
  }): Promise<void>;
}
