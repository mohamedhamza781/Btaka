import { useState } from "react";
import { Alert, Button, Rating, Stack, TextField, Typography } from "@mui/material";

/** Lets the customer rate the service and the courier of a delivered order (Story 28). */
export function RateOrder({ orderId, courierName, onRated }: {
  orderId: string;
  courierName?: string | null;
  onRated: () => void;
}) {
  const [stars, setStars] = useState<number | null>(null);
  const [courierStars, setCourierStars] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/b2c/orders/${encodeURIComponent(orderId)}/rate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stars, courierStars, comment: comment.trim() || undefined }),
      });
      const data = await res.json();
      if (data.ok) onRated();
      else setError(data.messageAr ?? "تعذر حفظ التقييم");
    } catch {
      setError("تعذر الاتصال، حاول مرة أخرى");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack spacing={1} onClick={(e) => e.stopPropagation()}>
      {[
        ["تقييم الخدمة", stars, setStars] as const,
        [courierName ? `تقييم المندوب ${courierName}` : "تقييم المندوب", courierStars, setCourierStars] as const,
      ].map(([label, value, set]) => (
        <Stack key={label} direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="body2" fontWeight={700}>{label}</Typography>
          <Rating value={value} onChange={(_, next) => set(next)} />
        </Stack>
      ))}
      <TextField size="small" fullWidth label="ملاحظة (اختيارية)" value={comment}
        onChange={(e) => setComment(e.target.value)} />
      {error && <Alert severity="error">{error}</Alert>}
      <Button variant="contained" disabled={busy || !stars || !courierStars} onClick={() => void send()}
        sx={{ borderRadius: 999, fontWeight: 700 }}>
        إرسال التقييم
      </Button>
    </Stack>
  );
}
