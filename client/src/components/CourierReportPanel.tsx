import { useState } from "react";
import {
  Alert, Box, Button, Card, CardContent, Stack, Table, TableBody, TableCell, TableContainer, TableHead,
  TableRow, TextField, Typography,
} from "@mui/material";

interface ReportRow {
  courierId: string;
  name: string;
  phone: string;
  vehicleName: string;
  deliveredCount: number;
  earned: number;
  deducted: number;
  net: number;
  paid: number;
  unpaid: number;
  currentBalanceDue: number;
}

const HEADERS = [
  "المندوب", "الهاتف", "المركبة", "طرود مسلّمة", "المستحقات (₪)", "الخصومات (₪)", "الصافي (₪)",
  "تم صرفه (₪)", "لم يُصرف (₪)", "الرصيد المستحق الحالي (₪)",
];

const toCells = (r: ReportRow) => [
  r.name, r.phone, r.vehicleName || "—", r.deliveredCount, r.earned, r.deducted, r.net, r.paid, r.unpaid,
  r.currentBalanceDue,
];

const today = () => new Date().toLocaleDateString("en-CA");
const monthStart = () => `${today().slice(0, 7)}-01`;

/** Statement of every courier for a chosen date range, exportable to Excel (CSV with BOM). */
export function CourierReportPanel() {
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    setError("");
    try {
      const data = await (await fetch(`/api/admin/reports/couriers?from=${from}&to=${to}`)).json();
      if (data.ok) setRows(data.rows);
      else setError(data.messageAr ?? "تعذر تحميل التقرير");
    } catch {
      setError("تعذر الاتصال بالخادم");
    } finally {
      setBusy(false);
    }
  }

  function exportExcel() {
    if (!rows) return;
    const cell = (v: unknown) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [HEADERS, ...rows.map(toCells)].map((cells) => cells.map(cell).join(","));
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `batka-couriers-${from}_${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const sum = (pick: (r: ReportRow) => number) =>
    Math.round((rows ?? []).reduce((s, r) => s + pick(r), 0) * 100) / 100;

  return (
    <Card sx={{ borderRadius: 2 }}>
      <CardContent sx={{ p: 2.5 }}>
        <Typography variant="h6" fontWeight={700} gutterBottom>
          تقرير المناديب (مستحقات · مصروف · غير مصروف)
        </Typography>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mb: 2 }} alignItems={{ sm: "center" }}>
          <TextField size="small" type="date" label="من" value={from} slotProps={{ inputLabel: { shrink: true } }}
            onChange={(e) => setFrom(e.target.value)} />
          <TextField size="small" type="date" label="إلى" value={to} slotProps={{ inputLabel: { shrink: true } }}
            onChange={(e) => setTo(e.target.value)} />
          <Button variant="outlined" size="small" onClick={() => { const d = today(); setFrom(`${d.slice(0, 7)}-01`); setTo(d); }}>
            هذا الشهر
          </Button>
          <Button variant="contained" size="small" disabled={busy || !from || !to} onClick={() => void load()}>
            عرض التقرير
          </Button>
          <Button variant="outlined" size="small" disabled={!rows?.length} onClick={exportExcel}>
            تصدير Excel
          </Button>
        </Stack>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {rows && (
          <>
            <TableContainer>
              <Table size="small" sx={{ minWidth: 900 }}>
                <TableHead>
                  <TableRow>{HEADERS.map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.courierId} hover>
                      {toCells(r).map((v, i) => <TableCell key={i}>{v}</TableCell>)}
                    </TableRow>
                  ))}
                  {rows.length === 0 && (
                    <TableRow><TableCell colSpan={HEADERS.length} align="center">لا يوجد مناديب.</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            <Box sx={{ mt: 1.5 }}>
              <Typography variant="body2" fontWeight={700}>
                الإجمالي — المستحقات: {sum((r) => r.earned)} ₪ · تم صرفه: {sum((r) => r.paid)} ₪ · لم يُصرف: {sum((r) => r.unpaid)} ₪
              </Typography>
              <Typography variant="caption" color="text.secondary">
                المستحقات = أجرة الطرود المسلّمة داخل الفترة، والمصروف = دفعات سُجّلت داخل الفترة، وغير المصروف = الصافي − المصروف.
              </Typography>
            </Box>
          </>
        )}
      </CardContent>
    </Card>
  );
}
