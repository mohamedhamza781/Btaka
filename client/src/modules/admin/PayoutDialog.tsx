import { useEffect, useState } from "react";
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { CloudUploadOutlined as UploadIcon } from "@mui/icons-material";
import { readReceiptFileAsDataUrl } from "../../utils/imageReceipt.ts";

export interface PayoutTarget {
  partyType: "COURIER" | "MERCHANT";
  partyId: string;
  name: string;
  balanceDue: number;
  bankName?: string;
  bankAccountNumber?: string;
  walletNumber?: string;
}

interface PayoutRow {
  id: string;
  amount: number;
  note: string;
  receiptUrl?: string | null;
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
  const [receiptUrl, setReceiptUrl] = useState("");
  const [receiptName, setReceiptName] = useState("");
  const [history, setHistory] = useState<PayoutRow[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    setAmount(target.balanceDue > 0 ? String(target.balanceDue) : "");
    setNote("");
    setReceiptUrl("");
    setReceiptName("");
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
          ...(courier && receiptUrl ? { receiptUrl } : {}),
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

          {target?.partyType === "COURIER" && (target.bankName || target.bankAccountNumber || target.walletNumber) && (
            <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: "#F8FAFC", border: "1px solid #E2E8F0" }}>
              <Typography variant="caption" fontWeight={800} display="block" gutterBottom>
                بيانات التحويل البنكي / المحفظة
              </Typography>
              {target.bankName && (
                <Typography variant="caption" display="block">
                  البنك: {target.bankName}
                </Typography>
              )}
              {target.bankAccountNumber && (
                <Typography variant="caption" display="block" sx={{ direction: "ltr", textAlign: "right" }}>
                  الحساب / IBAN: {target.bankAccountNumber}
                </Typography>
              )}
              {target.walletNumber && (
                <Typography variant="caption" display="block" sx={{ direction: "ltr", textAlign: "right" }}>
                  المحفظة: {target.walletNumber}
                </Typography>
              )}
            </Box>
          )}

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

          {target?.partyType === "COURIER" && (
            <Box>
              <Button component="label" fullWidth variant="outlined" startIcon={<UploadIcon />}>
                {receiptName ? `تم إرفاق الإشعار: ${receiptName}` : "إرفاق صورة إشعار التسديد (يصل للمندوب)"}
                <input
                  type="file"
                  hidden
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    try {
                      setReceiptUrl(await readReceiptFileAsDataUrl(file));
                      setReceiptName(file.name);
                    } catch {
                      props.onDone(false, "يرجى اختيار صورة صالحة لإشعار التسديد.");
                    }
                  }}
                />
              </Button>
              {receiptUrl && (
                <Box
                  component="img"
                  src={receiptUrl}
                  alt="إشعار التسديد"
                  sx={{ mt: 1, maxHeight: 110, borderRadius: 1.5, border: "1px solid #E2E8F0" }}
                />
              )}
            </Box>
          )}

          <Typography variant="subtitle2">الدفعات السابقة</Typography>
          {history.length === 0 && (
            <Typography variant="body2" color="text.secondary">
              لا توجد دفعات مسجلة.
            </Typography>
          )}
          {history.map((row) => (
            <Box key={row.id}>
              <Typography variant="body2">
                {new Date(row.createdAt).toLocaleDateString("ar-PS")} · {row.amount} ₪ · {row.recordedBy}
                {row.note ? ` · ${row.note}` : ""}
              </Typography>
              {row.receiptUrl && (
                <Button
                  size="small"
                  href={row.receiptUrl}
                  target="_blank"
                  rel="noreferrer"
                  sx={{ p: 0, minWidth: 0, fontSize: "0.75rem" }}
                >
                  عرض إشعار التسديد
                </Button>
              )}
            </Box>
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
