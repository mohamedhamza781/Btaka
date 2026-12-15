/**
 * Manual transfer payments (Story 10): the sender uploads the transfer
 * notification image and Operations confirms or rejects it.
 */
export type PaymentStatus = "PENDING_REVIEW" | "CONFIRMED" | "REJECTED";

export type PaymentDecision = Exclude<PaymentStatus, "PENDING_REVIEW">;

/** Largest accepted receipt image, as base64 data URL characters. */
export const MAX_RECEIPT_CHARS = 2_000_000;

const RECEIPT_DATA_URL = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/]+={0,2}$/i;

/** Customers may only submit an image they uploaded, never a remote link. */
export function isUploadedReceipt(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MAX_RECEIPT_CHARS &&
    RECEIPT_DATA_URL.test(value)
  );
}

export const RECEIPT_REQUIRED = {
  ok: false,
  error: "ReceiptRequired",
  messageAr: "يرجى إرفاق صورة واضحة لإشعار التحويل",
} as const;

/** Records without a status predate manual review and do not block dispatch. */
export function paymentBlocksDispatch(
  payment: { status?: PaymentStatus | null } | null | undefined,
): boolean {
  return Boolean(payment?.status && payment.status !== "CONFIRMED");
}

export const PAYMENT_NOT_CONFIGURED = {
  ok: false,
  error: "PaymentNotConfigured",
  messageAr: "بيانات الدفع غير متوفرة حالياً، يرجى التواصل مع الدعم",
} as const;

/** A method can take orders only when its account is filled in and switched on. */
export function isPaymentConfigured(
  cfg: {
    bankTransferEnabled: boolean;
    eWalletEnabled: boolean;
    bankAccountNumber: string;
    walletNumber: string;
  },
  method: string,
): boolean {
  return method === "E_WALLET"
    ? cfg.eWalletEnabled && cfg.walletNumber.trim() !== ""
    : cfg.bankTransferEnabled && cfg.bankAccountNumber.trim() !== "";
}
