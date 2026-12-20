import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from "@mui/material";

type Reason = "DAMAGED" | "LOST" | "OTHER";

interface DeductionRow {
  id: string;
  amount: number;
  reason: Reason;
  note: string;
  recordedBy: string;
  createdAt: string;
  voidedAt: string | null;
}

const REASONS: Array<{ value: Reason; label: string }> = [
  { value: "DAMAGED", label: "كسر أو ضرر في الطرد" },
  { value: "LOST", label: "فقدان الطرد" },
  { value: "OTHER", label: "سبب آخر" },
];

/**
 * Staff record a deduction from the courier's earnings for a damaged or lost
 * parcel, and can void a mistaken one (Story 35). The courier is taken from the order.
 */
export function CourierDeductionPanel({ orderId, courierName }: { orderId: string; courierName: string | null }) {
  const [rows, setRows] = useState<DeductionRow[]>([]);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason>("DAMAGED");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await (await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/courier-deductions`)).json();
      if (data.ok) setRows(data.deductions);
    } catch {
      // The list is informational; recording still works.
    }
  }, [orderId]);

  useEffect(() => {
    setRows([]);
    setOpen(false);
    setMessage(null);
    if (courierName) void load();
  }, [courierName, load]);

  if (!courierName) return null;

  const value = Number(amount);
  const valid = value > 0 && note.trim().length >= 3;

  async function call(path: string, body: unknown) {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      setMessage({ ok: Boolean(data.ok), text: data.messageAr ?? (data.ok ? "تم" : "تعذر تنفيذ الإجراء") });
      if (data.ok) {
        setOpen(false);
        setAmount("");
        setNote("");
        await load();
      }
    } catch {
      setMessage({ ok: false, text: "تعذر الاتصال بالخادم" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Box sx={{ p: 1.75, borderRadius: 2, bgcolor: "#FFF7F7", border: "1px solid #FECACA" }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: rows.length || open ? 1 : 0 }}>
        <Typography variant="subtitle2" fontWeight={800}>
          خصم على المندوب ({courierName})
        </Typography>
        {!open && (
          <Button size="small" color="error" variant="outlined" onClick={() => setOpen(true)}>
            إضافة خصم
          </Button>
        )}
      </Stack>

      {rows.map((row) => (
        <Stack key={row.id} direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1} sx={{ py: 0.75 }}>
          <Box sx={{ opacity: row.voidedAt ? 0.55 : 1 }}>
            <Typography variant="body2" fontWeight={700} sx={{ textDecoration: row.voidedAt ? "line-through" : "none" }}>
              {row.amount} ₪ · {REASONS.find((r) => r.value === row.reason)?.label}
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block">
              {row.note} — {row.recordedBy} · {new Date(row.createdAt).toLocaleDateString("ar-PS")}
              {row.voidedAt ? " · ملغى" : ""}
            </Typography>
          </Box>
          {!row.voidedAt && (
            <Button size="small" disabled={saving} onClick={() => void call(`courier-deduction/${row.id}/void`, {})}>
              إلغاء الخصم
            </Button>
          )}
        </Stack>
      ))}

      {open && (
        <Stack spacing={1.5} sx={{ mt: 1 }}>
          <TextField select size="small" label="السبب" value={reason} onChange={(e) => setReason(e.target.value as Reason)}>
            {REASONS.map((r) => (
              <MenuItem key={r.value} value={r.value}>
                {r.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            size="small"
            label="مبلغ الخصم (₪)"
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <TextField
            size="small"
            label="وصف المشكلة (يظهر للمندوب)"
            value={note}
            multiline
            minRows={2}
            slotProps={{ htmlInput: { maxLength: 300 } }}
            onChange={(e) => setNote(e.target.value)}
          />
          <Typography variant="caption" color="text.secondary">
            يُخصم المبلغ من أرباح المندوب ويصله إشعار وتفاصيل الخصم في محفظته. إذا كان أكبر من رصيده يُسترد من أرباحه القادمة.
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button
              variant="contained"
              color="error"
              disabled={!valid || saving}
              onClick={() => void call("courier-deduction", { reason, amount: value, note: note.trim() })}
            >
              تأكيد الخصم
            </Button>
            <Button disabled={saving} onClick={() => setOpen(false)}>
              إلغاء
            </Button>
          </Stack>
        </Stack>
      )}
      {message && (
        <Alert severity={message.ok ? "success" : "error"} sx={{ mt: 1 }}>
          {message.text}
        </Alert>
      )}
    </Box>
  );
}
