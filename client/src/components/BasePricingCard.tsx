import { useEffect, useState } from "react";
import { Alert, Button, Card, CardContent, Grid2, TextField, Typography } from "@mui/material";
import { useNotify } from "./NotificationProvider.tsx";

/** The base delivery fee and the driver's commission share, saved in the pricing settings. */
export function BasePricingCard({
  baseFee,
  commissionPct,
  canEdit,
  onSaved,
}: {
  baseFee: number | null;
  commissionPct: number | null;
  canEdit: boolean;
  onSaved: () => unknown;
}) {
  const { showToast } = useNotify();
  const [fee, setFee] = useState("");
  const [pct, setPct] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => setFee(baseFee === null ? "" : String(baseFee)), [baseFee]);
  useEffect(() => setPct(commissionPct === null ? "" : String(commissionPct)), [commissionPct]);

  const pctNumber = Number(pct);
  const valid = fee.trim() !== "" && pct.trim() !== "" && Number(fee) >= 0 && pctNumber >= 0 && pctNumber <= 100;

  async function save() {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseFee: Number(fee), driverCommissionPct: pctNumber }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showToast(data.messageAr ?? "تعذر حفظ التسعير", "error");
        return;
      }
      showToast("تم تحديث التعرفة وعمولة السائق", "success");
      await onSaved();
    } catch {
      showToast("تعذر الاتصال بالخادم", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card sx={{ borderRadius: 2 }}>
      <CardContent sx={{ p: 3 }}>
        <Typography variant="h6" fontWeight={700} gutterBottom>
          التعرفة الأساسية وعمولة السائق
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          تُطبق التعرفة الأساسية عندما لا يوجد سعر للحي أو للمسار. وتُحسب أجرة المندوب بهذه النسبة إن لم تحدد أجرة للطلب.
        </Typography>
        {!canEdit && (
          <Alert severity="info" sx={{ mb: 2, borderRadius: 2 }}>
            ليس لديك صلاحية تعديل التسعير — وضع العرض فقط.
          </Alert>
        )}
        <Grid2 container spacing={2} sx={{ mb: 2 }}>
          <Grid2 size={{ xs: 12, sm: 4 }}>
            <TextField fullWidth size="small" type="number" label="التعرفة الأساسية (₪)" value={fee}
              disabled={!canEdit} onChange={(e) => setFee(e.target.value)} />
          </Grid2>
          <Grid2 size={{ xs: 12, sm: 4 }}>
            <TextField fullWidth size="small" type="number" label="نسبة عمولة السائق (%)" value={pct}
              disabled={!canEdit} onChange={(e) => setPct(e.target.value)}
              error={pct.trim() !== "" && (pctNumber < 0 || pctNumber > 100)} />
          </Grid2>
          <Grid2 size={{ xs: 12, sm: 4 }}>
            <TextField fullWidth size="small" disabled label="نسبة عمولة المنصة (%)"
              value={pct.trim() === "" || Number.isNaN(pctNumber) ? "" : 100 - pctNumber} />
          </Grid2>
        </Grid2>
        {canEdit && (
          <Button variant="contained" disabled={!valid || busy} onClick={() => void save()}>
            حفظ التعرفة والعمولة
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
