import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, Stack, TextField, Typography } from "@mui/material";
import { useLiveRefresh } from "../../hooks/useLiveRefresh.ts";

interface RefundView {
  refundId: string;
  status: "PENDING_REVIEW" | "APPROVED" | string;
  paid: number;
  amount: number | null;
  kept: number | null;
  payoutTo: string | null;
  transferredAt: string | null;
  transferReceiptUrl: string | null;
}

/**
 * A returned or cancelled order that was paid: what comes back to the customer, the number to send it to, and,
 * once finance has sent it, the transfer notice. Nothing shows when no refund exists for the order.
 */
export function RefundAccountCard({ orderId, apiBase = "/api/b2c" }: { orderId: string; apiBase?: string }) {
  const [refund, setRefund] = useState<RefundView | null>(null);
  const [account, setAccount] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${apiBase}/orders/${encodeURIComponent(orderId)}/refund`);
      const data = await res.json();
      if (data.ok) setRefund(data.refund ?? null);
    } catch {
      // Offline: keep what is shown.
    }
  }, [orderId, apiBase]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefresh(() => void load());
  useEffect(() => {
    if (refund?.payoutTo) setAccount((cur) => cur || refund.payoutTo!);
  }, [refund?.payoutTo]);

  if (!refund) return null;

  async function save() {
    setSaving(true);
    try {
      const res = await fetch(`${apiBase}/orders/${encodeURIComponent(orderId)}/refund-account`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: account.trim() }),
      });
      const data = await res.json();
      setMessage({ ok: Boolean(data.ok), text: data.messageAr ?? (data.ok ? "تم الحفظ" : "تعذر الحفظ") });
      if (data.ok) await load();
    } catch {
      setMessage({ ok: false, text: "تعذر الاتصال بالخادم" });
    } finally {
      setSaving(false);
    }
  }

  const sent = Boolean(refund.transferredAt);
  return (
    <Box sx={{ border: "1px solid #BFDBFE", bgcolor: "#EFF6FF", borderRadius: 2.5, p: 1.75 }}>
      <Stack spacing={1}>
        <Typography variant="subtitle2" fontWeight={900}>المبلغ المسترجع</Typography>
        <Typography variant="body2">
          دفعت <strong>{refund.paid} ₪</strong>
          {refund.amount !== null ? (
            <>
              {" "}— يُرجع لك <strong>{refund.amount} ₪</strong>
              {refund.kept ? ` (خُصم ${refund.kept} ₪ مقابل رحلة التوصيل)` : ""}
            </>
          ) : (
            " — المالية تحدد المبلغ المسترجع قريباً"
          )}
        </Typography>

        {sent ? (
          <>
            <Alert severity="success" sx={{ borderRadius: 2 }}>
              تم تحويل المبلغ إلى {refund.payoutTo} بتاريخ {new Date(refund.transferredAt!).toLocaleDateString("ar-PS")}
            </Alert>
            {refund.transferReceiptUrl && (
              <Box
                component="a"
                href={refund.transferReceiptUrl}
                target="_blank"
                rel="noopener noreferrer"
                sx={{ display: "block" }}
              >
                <Box
                  component="img"
                  src={refund.transferReceiptUrl}
                  alt="إشعار التحويل"
                  sx={{ width: "100%", maxHeight: 220, objectFit: "contain", borderRadius: 1.5, border: "1px solid #E2E8F0", bgcolor: "#FFFFFF" }}
                />
              </Box>
            )}
          </>
        ) : (
          <>
            <Typography variant="caption" color="text.secondary">
              اكتب رقم المحفظة أو الحساب الذي تريد استلام المبلغ عليه، وسنحوّل لك الباقي ونرفع إشعار التحويل هنا.
            </Typography>
            <Stack direction="row" spacing={1}>
              <TextField
                size="small"
                fullWidth
                placeholder="رقم التحويل (محفظة أو حساب)"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                slotProps={{ htmlInput: { maxLength: 80, dir: "ltr" } }}
              />
              <Button variant="contained" disabled={saving || account.trim().length < 3} onClick={() => void save()} sx={{ whiteSpace: "nowrap" }}>
                {refund.payoutTo ? "تعديل" : "حفظ"}
              </Button>
            </Stack>
            {refund.payoutTo && !message && (
              <Typography variant="caption" color="success.main" fontWeight={700}>
                محفوظ: {refund.payoutTo} — بانتظار تحويل المالية
              </Typography>
            )}
            {message && <Alert severity={message.ok ? "success" : "error"} sx={{ borderRadius: 2 }}>{message.text}</Alert>}
          </>
        )}
      </Stack>
    </Box>
  );
}
