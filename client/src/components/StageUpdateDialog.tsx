import { useEffect, useState } from "react";
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography,
} from "@mui/material";
import { CallOutlined as CallIcon } from "@mui/icons-material";
import { useNotify } from "./NotificationProvider.tsx";

export interface StageOrder {
  orderId: string;
  trackingNumber: string;
  status: string;
  courierAccept?: string;
  assignedCourierName?: string | null;
  assignedCourierPhone?: string | null;
}

const LABELS: Record<string, string> = {
  ACCEPTED: "قبل المندوب الطلب (في الطريق إلى المرسل)",
  PARCEL_PICKED_UP: "استلم الطرد من المرسل",
  OUT_FOR_DELIVERY: "في الطريق للتسليم",
  DELIVERED: "سلّم الطرد للمستلم",
  DELIVERY_FAILED: "تعذر التسليم",
};

/** What staff may record next on behalf of the courier. */
function nextStages(order: StageOrder): string[] {
  const flow = ["COURIER_ASSIGNED", "PARCEL_PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"];
  const current = flow.indexOf(order.status);
  if (current < 0 || order.status === "DELIVERED") return [];
  const later = flow.slice(current + 1);
  const accept = order.status === "COURIER_ASSIGNED" && order.courierAccept !== "ACCEPTED" ? ["ACCEPTED"] : [];
  return [...accept, ...later, "DELIVERY_FAILED"];
}

/** Staff update where the parcel is when the courier cannot (no connection); the customer sees it. */
export function StageUpdateDialog({ order, onClose, onDone }: {
  order: StageOrder | null;
  onClose: () => void;
  onDone: () => void | Promise<void>;
}) {
  const { showDialog } = useNotify();
  const [stage, setStage] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStage("");
    setNote("");
  }, [order?.orderId]);

  async function save() {
    if (!order || !stage) return;
    setBusy(true);
    const url =
      stage === "ACCEPTED"
        ? `/api/admin/orders/${encodeURIComponent(order.orderId)}/courier-accepted`
        : `/api/admin/orders/${encodeURIComponent(order.orderId)}/stage`;
    const body = stage === "ACCEPTED" ? {} : { stage, note: note.trim() || undefined };
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (data.ok) onClose();
      showDialog({
        kind: data.ok ? "success" : "error",
        title: data.ok ? "تم تحديث المرحلة" : "تعذر تحديث المرحلة",
        message: data.messageAr ?? "تعذر تنفيذ الإجراء على الطلب.",
        referenceLabel: "رقم التتبع",
        referenceValue: order.trackingNumber,
      });
      await onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(order)} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle fontWeight={800}>تحديث مرحلة الطرد — {order?.trackingNumber}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          تأكد من السائق {order?.assignedCourierName} أولاً. يصل الزبون إشعار بالمرحلة الجديدة.
        </Typography>
        {order?.assignedCourierPhone && (
          <Button size="small" variant="outlined" startIcon={<CallIcon />} href={`tel:${order.assignedCourierPhone}`} sx={{ mb: 2 }}>
            اتصال بالسائق
          </Button>
        )}
        <TextField select fullWidth label="وصل الطرد إلى مرحلة" value={stage} onChange={(e) => setStage(e.target.value)}>
          {(order ? nextStages(order) : []).map((s) => (
            <MenuItem key={s} value={s}>{LABELS[s] ?? s}</MenuItem>
          ))}
        </TextField>
        {stage !== "ACCEPTED" && (
          <TextField
            fullWidth multiline rows={2}
            label={stage === "DELIVERY_FAILED" ? "سبب التعذر (مطلوب)" : "ملاحظة (اختيارية، تظهر في السجل)"}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            sx={{ mt: 2 }}
          />
        )}
        {stage === "DELIVERED" && (
          <Alert severity="warning" sx={{ mt: 2 }}>هذا يغلق الطلب نهائياً ولا يمكن التراجع عنه.</Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>إلغاء</Button>
        <Button variant="contained" disabled={busy || !stage || (stage === "DELIVERY_FAILED" && !note.trim())} onClick={() => void save()}>
          تأكيد المرحلة
        </Button>
      </DialogActions>
    </Dialog>
  );
}
