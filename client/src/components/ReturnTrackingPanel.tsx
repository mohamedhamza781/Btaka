import { useState } from "react";
import {
  Alert, Box, Button, Card, CardContent, Chip, Stack, Step, StepLabel, Stepper, TextField, Typography,
} from "@mui/material";

type Stage = "RETURN_STARTED" | "IN_TRANSIT" | "RETURNED";

export interface ReturnOrder {
  orderId: string;
  trackingNumber: string;
  merchantName?: string | null;
  senderName?: string;
  recipient?: { name: string };
  parcelBrief?: string;
  returnStage?: string | null;
  returnNote?: string | null;
}

const STEPS = ["بدء الإرجاع", "في الطريق للمُرسِل", "سُلّم للمُرسِل / المتجر"];
const INDEX: Record<Stage, number> = { RETURN_STARTED: 0, IN_TRANSIT: 1, RETURNED: 3 };
const NEXT: Record<Stage, { stage: Stage; label: string } | null> = {
  RETURN_STARTED: { stage: "IN_TRANSIT", label: "الطرد في الطريق للمُرسِل" },
  IN_TRANSIT: { stage: "RETURNED", label: "تم التسليم للمُرسِل / المتجر" },
  RETURNED: null,
};

/** Documents a parcel's way back, for any order already on the system. */
export function ReturnTrackingPanel({ orders, onChanged }: {
  orders: ReturnOrder[];
  onChanged: () => void | Promise<void>;
}) {
  const [tracking, setTracking] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(trackingNumber: string, stage: Stage, text: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/orders/return-tracking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackingNumber, stage, ...(text.trim() ? { note: text.trim() } : {}) }),
      });
      const data = await res.json();
      setMessage({ ok: Boolean(data.ok), text: data.messageAr ?? (data.ok ? "تم" : "تعذر التنفيذ") });
      if (data.ok) {
        setTracking("");
        setNote("");
        await onChanged();
      }
    } catch {
      setMessage({ ok: false, text: "تعذر الاتصال بالخادم" });
    } finally {
      setBusy(false);
    }
  }

  const tracked = orders.filter((o) => o.returnStage);
  const open = tracked.filter((o) => o.returnStage !== "RETURNED");
  const closed = tracked.filter((o) => o.returnStage === "RETURNED");

  return (
    <Card sx={{ borderRadius: 2, mb: 3 }}>
      <CardContent sx={{ p: 3 }}>
        <Typography variant="h6" fontWeight={700} gutterBottom>
          توثيق مرتجع جديد
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          اكتب رقم تتبع أي طلب موجود على النظام لبدء توثيق إرجاعه إلى المُرسِل أو المتجر.
        </Typography>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.25} sx={{ mb: 1 }}>
          <TextField size="small" label="رقم التتبع" value={tracking} onChange={(e) => setTracking(e.target.value)} />
          <TextField size="small" fullWidth label="ملاحظة (سبب الإرجاع)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button variant="contained" disabled={busy || !tracking.trim()} sx={{ whiteSpace: "nowrap" }}
            onClick={() => void send(tracking.trim(), "RETURN_STARTED", note)}>
            بدء الإرجاع
          </Button>
        </Stack>
        {message && <Alert severity={message.ok ? "success" : "error"} sx={{ mb: 1 }}>{message.text}</Alert>}

        <Stack spacing={1.5} sx={{ mt: 2 }}>
          {open.map((o) => (
            <Box key={o.orderId} sx={{ border: "1px solid #E2E8F0", borderRadius: 2, p: 2 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                <Typography fontWeight={800}>
                  {o.trackingNumber} — {o.merchantName || o.senderName || "—"}
                </Typography>
                <Chip size="small" color="warning" label="قيد الإرجاع" />
              </Stack>
              {o.returnNote && <Typography variant="body2" color="text.secondary">{o.returnNote}</Typography>}
              <Stepper activeStep={INDEX[o.returnStage as Stage] ?? 0} alternativeLabel sx={{ my: 1.5 }}>
                {STEPS.map((s) => <Step key={s}><StepLabel>{s}</StepLabel></Step>)}
              </Stepper>
              {NEXT[o.returnStage as Stage] && (
                <Button size="small" variant="contained" disabled={busy}
                  onClick={() => void send(o.trackingNumber, NEXT[o.returnStage as Stage]!.stage, "")}>
                  {NEXT[o.returnStage as Stage]!.label}
                </Button>
              )}
            </Box>
          ))}
          {open.length === 0 && (
            <Typography variant="body2" color="text.secondary" align="center">لا توجد مرتجعات قيد التوثيق.</Typography>
          )}
          {closed.length > 0 && (
            <Typography variant="caption" color="text.secondary">
              أُعيدت إلى أصحابها: {closed.map((o) => o.trackingNumber).join("، ")}
            </Typography>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}
