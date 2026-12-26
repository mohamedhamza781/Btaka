import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, Box, Button, Card, CardContent, Stack, TextField, Typography } from "@mui/material";
import { useLiveRefresh } from "../hooks/useLiveRefresh.ts";

/** Loads a staff work queue and posts a decision on one of its items. */
function useQueue<T>(url: string, key: string) {
  const [items, setItems] = useState<T[]>([]);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await (await fetch(url)).json();
      if (data.ok) setItems(data[key]);
    } catch {
      setMessage("تعذر الاتصال بالخادم");
    }
  }, [url, key]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefresh(() => void load());

  async function decide(path: string, body: unknown) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    setMessage(data.messageAr ?? "تعذر تنفيذ القرار");
    await load();
  }

  return { items, message, decide, clear: () => setMessage("") };
}

function Queue({ title, message, onClear, children }: {
  title: string;
  message: string;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <Card sx={{ borderRadius: 2 }}>
      <CardContent sx={{ p: 2.5 }}>
        <Typography variant="subtitle1" fontWeight={800} gutterBottom>
          {title}
        </Typography>
        {message && (
          <Alert severity="info" onClose={onClear} sx={{ mb: 1 }}>
            {message}
          </Alert>
        )}
        <Stack spacing={1}>{children}</Stack>
      </CardContent>
    </Card>
  );
}

const rowSx = { border: "1px solid #E2E8F0", borderRadius: 2, p: 1.25 };

interface CancelRequest {
  orderId: string;
  trackingNumber: string;
  senderName: string;
  senderPhone: string;
}

export function CancelRequestsPanel() {
  const { items, message, decide, clear } = useQueue<CancelRequest>("/api/admin/cancel-requests", "requests");
  if (items.length === 0 && !message) return null;
  return (
    <Queue title={`طلبات الإلغاء (${items.length})`} message={message} onClear={clear}>
      {items.map((r) => (
        <Stack key={r.orderId} direction="row" spacing={1} alignItems="center" flexWrap="wrap" sx={rowSx}>
          <Box sx={{ flex: 1, minWidth: 180 }}>
            <Typography variant="body2" fontWeight={700}>{r.trackingNumber}</Typography>
            <Typography variant="caption" color="text.secondary">{r.senderName} · {r.senderPhone}</Typography>
          </Box>
          <Button size="small" variant="contained" color="error"
            onClick={() => void decide(`/api/admin/orders/${r.orderId}/cancel-decision`, { decision: "APPROVED" })}>
            موافقة على الإلغاء
          </Button>
          <Button size="small" variant="outlined"
            onClick={() => void decide(`/api/admin/orders/${r.orderId}/cancel-decision`, { decision: "REJECTED" })}>
            رفض
          </Button>
        </Stack>
      ))}
    </Queue>
  );
}

interface Refund {
  refundId: string;
  trackingNumber: string;
  amount: number | null;
  paidAmount: number;
  payerName: string;
  payerPhone: string;
  note: string | null;
}

export function RefundsPanel() {
  const { items, message, decide, clear } = useQueue<Refund>("/api/admin/refunds", "refunds");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  return (
    <Queue title={`طلبات الاسترجاع المعلقة (${items.length})`} message={message} onClear={clear}>
      {items.length === 0 && (
        <Typography variant="body2" color="text.secondary">لا توجد طلبات استرجاع.</Typography>
      )}
      {items.map((r) => {
        const proposed = r.amount === null ? null : Math.round((r.paidAmount - r.amount) * 100) / 100;
        const value = amounts[r.refundId] ?? String(proposed ?? "");
        const kept = Number(value);
        const invalid = value === "" || !Number.isFinite(kept) || kept < 0 || kept >= r.paidAmount;
        const refund = invalid ? null : Math.round((r.paidAmount - kept) * 100) / 100;
        return (
          <Stack key={r.refundId} direction="row" spacing={1} alignItems="center" flexWrap="wrap" sx={rowSx}>
            <Box sx={{ flex: 1, minWidth: 180 }}>
              <Typography variant="body2" fontWeight={700}>
                {r.trackingNumber} · المدفوع {r.paidAmount} ₪
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {r.payerName} · {r.payerPhone}{r.note ? ` — ${r.note}` : ""}
              </Typography>
            </Box>
            <TextField size="small" type="number" label="المخصوم (₪)" sx={{ width: 120 }} value={value} error={invalid && value !== ""}
              helperText={proposed !== null ? `مقترح العمليات: ${proposed}` : "العمليات لم تقترح خصماً"}
              onChange={(e) => setAmounts({ ...amounts, [r.refundId]: e.target.value })} />
            <Typography variant="body2" fontWeight={800} color="primary" sx={{ minWidth: 100 }}>
              {refund === null ? "—" : `يُرجع ${refund} ₪`}
            </Typography>
            <Button size="small" variant="contained" disabled={refund === null}
              onClick={() => void decide(`/api/admin/refunds/${r.refundId}/decision`, { status: "APPROVED", amount: refund! })}>
              قبول وخصم
            </Button>
            <Button size="small" variant="outlined" color="error"
              onClick={() => void decide(`/api/admin/refunds/${r.refundId}/decision`, { status: "REJECTED" })}>
              رفض
            </Button>
          </Stack>
        );
      })}
    </Queue>
  );
}
