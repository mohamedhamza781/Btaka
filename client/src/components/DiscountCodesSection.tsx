import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";

interface DiscountRow {
  id: string;
  code: string;
  kind: "PERCENT" | "FIXED";
  value: number;
  maxDiscount: number | null;
  minFee: number | null;
  expiresAt: string | null;
  maxUses: number | null;
  perCustomerLimit: number;
  usedCount: number;
  isActive: boolean;
  note: string;
  createdBy: string;
}

const emptyForm = {
  code: "",
  kind: "PERCENT" as "PERCENT" | "FIXED",
  value: "",
  maxDiscount: "",
  minFee: "",
  expiresAt: "",
  maxUses: "",
  perCustomerLimit: "1",
  note: "",
};

const num = (v: string) => (v.trim() === "" ? null : Number(v));

/** Operations and Admin create discount codes and watch how they are used (Story 37). */
export function DiscountCodesSection() {
  const [rows, setRows] = useState<DiscountRow[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await (await fetch("/api/admin/discounts")).json();
      if (data.ok) setRows(data.discounts);
    } catch {
      setMessage({ ok: false, text: "تعذر تحميل الأكواد" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const set = (key: keyof typeof emptyForm) => (e: { target: { value: string } }) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const valid =
    /^[A-Za-z0-9_-]{3,30}$/.test(form.code.trim()) &&
    Number(form.value) > 0 &&
    (form.kind === "FIXED" || Number(form.value) <= 100);

  async function create() {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/discounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: form.code.trim(),
          kind: form.kind,
          value: Number(form.value),
          maxDiscount: num(form.maxDiscount),
          minFee: num(form.minFee),
          expiresAt: form.expiresAt ? new Date(`${form.expiresAt}T23:59:59`).toISOString() : null,
          maxUses: num(form.maxUses),
          perCustomerLimit: Number(form.perCustomerLimit) || 1,
          note: form.note.trim(),
        }),
      });
      const data = await res.json();
      setMessage({ ok: Boolean(data.ok), text: data.messageAr ?? (data.ok ? "تم" : "تعذر إنشاء الكود") });
      if (data.ok) {
        setForm(emptyForm);
        await load();
      }
    } catch {
      setMessage({ ok: false, text: "تعذر الاتصال بالخادم" });
    } finally {
      setSaving(false);
    }
  }

  async function toggle(row: DiscountRow) {
    await fetch(`/api/admin/discounts/${row.id}/active`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !row.isActive }),
    });
    await load();
  }

  const describe = (r: DiscountRow) =>
    r.kind === "PERCENT" ? `${r.value}%${r.maxDiscount ? ` (حتى ${r.maxDiscount} ₪)` : ""}` : `${r.value} ₪`;

  return (
    <Stack spacing={2.5}>
      <Card variant="outlined" sx={{ borderRadius: 2 }}>
        <CardContent>
          <Typography variant="subtitle1" fontWeight={800} gutterBottom>
            إنشاء كود خصم
          </Typography>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", lg: "repeat(4, 1fr)" } }}>
            <TextField size="small" label="الكود (أحرف إنجليزية وأرقام)" value={form.code} onChange={set("code")} slotProps={{ htmlInput: { maxLength: 30, dir: "ltr" } }} />
            <TextField select size="small" label="نوع الخصم" value={form.kind} onChange={set("kind")}>
              <MenuItem value="PERCENT">نسبة مئوية %</MenuItem>
              <MenuItem value="FIXED">مبلغ ثابت ₪</MenuItem>
            </TextField>
            <TextField size="small" type="number" label={form.kind === "PERCENT" ? "النسبة (1-100)" : "المبلغ (₪)"} value={form.value} onChange={set("value")} />
            {form.kind === "PERCENT" && (
              <TextField size="small" type="number" label="أقصى خصم بالشيكل (اختياري)" value={form.maxDiscount} onChange={set("maxDiscount")} />
            )}
            <TextField size="small" type="number" label="أقل رسوم توصيل لتطبيق الكود (اختياري)" value={form.minFee} onChange={set("minFee")} />
            <TextField size="small" type="date" label="تاريخ الانتهاء (اختياري)" value={form.expiresAt} onChange={set("expiresAt")} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField size="small" type="number" label="إجمالي مرات الاستخدام (اختياري)" value={form.maxUses} onChange={set("maxUses")} />
            <TextField size="small" type="number" label="مرات الاستخدام لكل زبون" value={form.perCustomerLimit} onChange={set("perCustomerLimit")} />
            <TextField size="small" label="ملاحظة داخلية (اختياري)" value={form.note} onChange={set("note")} slotProps={{ htmlInput: { maxLength: 200 } }} sx={{ gridColumn: { sm: "span 2" } }} />
          </Box>
          <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mt: 2 }}>
            <Button variant="contained" disabled={!valid || saving} onClick={() => void create()} sx={{ minHeight: 40, px: 3 }}>
              إنشاء الكود
            </Button>
            <Typography variant="caption" color="text.secondary">
              الخصم يُحسب على رسوم التوصيل فقط، ولا يتأثر أجر المندوب به.
            </Typography>
          </Stack>
          {message && (
            <Alert severity={message.ok ? "success" : "error"} sx={{ mt: 1.5 }}>
              {message.text}
            </Alert>
          )}
        </CardContent>
      </Card>

      <Typography variant="subtitle1" fontWeight={800}>
        الأكواد الحالية ({rows.length})
      </Typography>
      {rows.length === 0 && <Alert severity="info">لا توجد أكواد بعد.</Alert>}
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)", xl: "repeat(3, 1fr)" } }}>
        {rows.map((r) => {
          const expired = r.expiresAt ? new Date(r.expiresAt).getTime() <= Date.now() : false;
          const exhausted = r.maxUses !== null && r.usedCount >= r.maxUses;
          return (
            <Card key={r.id} variant="outlined" sx={{ borderRadius: 2, opacity: r.isActive ? 1 : 0.65 }}>
              <CardContent sx={{ p: 2 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Typography fontWeight={800} dir="ltr">
                    {r.code}
                  </Typography>
                  <Switch checked={r.isActive} onChange={() => void toggle(r)} inputProps={{ "aria-label": "تفعيل الكود" }} />
                </Stack>
                <Typography variant="h6" color="primary" fontWeight={800}>
                  {describe(r)}
                </Typography>
                <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ my: 1 }}>
                  <Chip size="small" label={`استُخدم ${r.usedCount}${r.maxUses ? ` من ${r.maxUses}` : ""}`} />
                  <Chip size="small" label={`${r.perCustomerLimit} لكل زبون`} />
                  {r.minFee ? <Chip size="small" label={`حد أدنى ${r.minFee} ₪`} /> : null}
                  {r.expiresAt && <Chip size="small" color={expired ? "error" : "default"} label={expired ? "منتهي" : `ينتهي ${new Date(r.expiresAt).toLocaleDateString("ar-PS")}`} />}
                  {exhausted && <Chip size="small" color="warning" label="استُنفد" />}
                </Stack>
                {r.note && (
                  <Typography variant="caption" color="text.secondary" display="block">
                    {r.note}
                  </Typography>
                )}
                <Typography variant="caption" color="text.secondary">
                  أنشأه: {r.createdBy}
                </Typography>
              </CardContent>
            </Card>
          );
        })}
      </Box>
    </Stack>
  );
}
