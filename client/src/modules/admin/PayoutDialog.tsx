import { useEffect, useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from "@mui/material";

export interface PayoutTarget {
  partyType: "COURIER" | "MERCHANT";
  partyId: string;
  name: string;
  balanceDue: number;
}

interface PayoutRow {
  id: string;
  amount: number;
  note: string;
  recordedBy: string;
  createdAt: string;
}

/** Records money handed over and shows the earlier entries (AC 21.2). */
export function PayoutDialog(props: {
  target: PayoutTarget | null;
  onClose: () => void;
  onDone: (ok: boolean, message: string) => void;
}) {
  const { target } = props;
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [history, setHistory] = useState<PayoutRow[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    setAmount(target.balanceDue > 0 ? String(target.balanceDue) : "");
    setNote("");
    setHistory([]);
    void fetch(`/api/admin/finance/payouts?partyType=${target.partyType}&partyId=${encodeURIComponent(target.partyId)}`)
      .then((res) => res.json())
      .then((data) => data.ok && setHistory(data.payouts))
      .catch(() => {});
  }, [target?.partyType, target?.partyId]);

  const value = Number(amount);
  const valid = Boolean(target) && value > 0 && value <= (target?.balanceDue ?? 0);

  async function save() {
    if (!target || !valid) return;
    setSaving(true);
    const courier = target.partyType === "COURIER";
    try {
      const res = await fetch(`/api/admin/finance/${courier ? "approve-payout" : "settle-merchant"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(courier ? { courierId: target.partyId } : { merchantId: target.partyId }),
          amount: value,
          note: note.trim(),
        }),
      });
      const data = await res.json();
      props.onDone(Boolean(data.ok), data.messageAr ?? "تعذر تسجيل الدفعة");
    } catch {
      props.onDone(false, "تعذر الاتصال بالخادم");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={Boolean(target)} onClose={props.onClose} fullWidth maxWidth="xs">
      <DialogTitle>تسجيل دفعة: {target?.name}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2">المتبقي المستحق: {target?.balanceDue ?? 0} ₪</Typography>
          <TextField
            label="المبلغ (₪)"
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <TextField
            label="ملاحظة (اختياري)"
            value={note}
            slotProps={{ htmlInput: { maxLength: 200 } }}
            onChange={(e) => setNote(e.target.value)}
          />
          <Typography variant="subtitle2">الدفعات السابقة</Typography>
          {history.length === 0 && (
            <Typography variant="body2" color="text.secondary">
              لا توجد دفعات مسجلة.
            </Typography>
          )}
          {history.map((row) => (
            <Typography key={row.id} variant="body2">
              {new Date(row.createdAt).toLocaleDateString("ar-PS")} · {row.amount} ₪ · {row.recordedBy}
              {row.note ? ` · ${row.note}` : ""}
            </Typography>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose}>إغلاق</Button>
        <Button variant="contained" disabled={!valid || saving} onClick={() => void save()}>
          تسجيل الدفعة
        </Button>
      </DialogActions>
    </Dialog>
  );
}
