import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { CallOutlined as CallIcon } from "@mui/icons-material";
import { useNotify } from "../../components/NotificationProvider.tsx";

export interface CancelRequestTarget {
  orderId: string;
  trackingNumber: string;
}

/**
 * A store asks Operations to cancel an order no courier has accepted yet. It must first speak to
 * Operations, so the number comes first; Operations then decide on the request.
 */
export function CancelRequestDialog({
  order,
  supportPhone,
  onClose,
  onDone,
}: {
  order: CancelRequestTarget | null;
  supportPhone: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { showToast, showDialog } = useNotify();
  const [contacted, setContacted] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (order) {
      setContacted(false);
      setReason("");
    }
  }, [order]);

  async function submit() {
    if (!order || !contacted || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/b2b/orders/${encodeURIComponent(order.orderId)}/cancel-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reason.trim() ? { reason: reason.trim() } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showDialog({ kind: "error", title: "تعذر إرسال طلب الإلغاء", message: data.messageAr ?? "حدث خطأ، حاول مرة أخرى." });
        onDone();
        onClose();
        return;
      }
      showToast(data.messageAr ?? "تم إرسال طلب الإلغاء", "success");
      onDone();
      onClose();
    } catch {
      showToast("تعذر الاتصال بالخادم", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(order)} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle fontWeight={800}>إلغاء الطلب {order?.trackingNumber}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 0.5 }}>
          <Alert severity="warning" sx={{ borderRadius: 2 }}>
            لا يمكن إلغاء الطلب إلا قبل أن يوافق عليه مندوب. تواصل مع العمليات أولاً، ثم أرسل طلب الإلغاء وسيقرر الفريق.
          </Alert>
          {supportPhone ? (
            <Button variant="outlined" startIcon={<CallIcon />} href={`tel:${supportPhone}`} sx={{ fontWeight: 800 }}>
              اتصال بالعمليات: {supportPhone}
            </Button>
          ) : (
            <Typography variant="body2" color="text.secondary">
              رقم العمليات غير مضاف في الإعدادات بعد.
            </Typography>
          )}
          <FormControlLabel
            control={<Checkbox checked={contacted} onChange={(e) => setContacted(e.target.checked)} />}
            label="تواصلت مع العمليات"
          />
          <TextField
            multiline
            rows={2}
            label="سبب الإلغاء (اختياري)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 300 } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>رجوع</Button>
        <Button variant="contained" color="error" disabled={!contacted || busy} onClick={() => void submit()}>
          إرسال طلب الإلغاء
        </Button>
      </DialogActions>
    </Dialog>
  );
}
