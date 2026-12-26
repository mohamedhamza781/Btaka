import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert, Avatar, Box, Button, Card, CardContent, Checkbox, Chip, Collapse, Dialog, DialogActions, DialogContent,
  DialogTitle, IconButton, InputAdornment, Stack, Table, TableBody,
  TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip, Typography,
} from "@mui/material";
import { ExpandMore as ExpandIcon, Search as SearchIcon, SmsOutlined as SmsIcon } from "@mui/icons-material";
import { useLiveRefresh } from "../hooks/useLiveRefresh.ts";

interface CustomerRow {
  customerId: string;
  name: string;
  phone: string;
  email: string;
  avatarUrl: string | null;
  isActive: boolean;
  createdAt: string;
  addresses: Array<{
    label: string; governorate: string; city: string; area: string;
    neighborhood: string; details: string; isDefault: boolean;
  }>;
  orders: { total: number; delivered: number; cancelled: number; spent: number; lastOrderAt: string | null };
  complaints: number;
}

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("ar-EG", { dateStyle: "medium" }) : "—");

/** Every registered customer: contact data, saved addresses, order history and complaints. */
export function CustomersSection() {
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  // Who gets the next message: a ticked group, or the one customer whose row button was pressed.
  const [picked, setPicked] = useState<string[]>([]);
  const [target, setTarget] = useState<string[] | null>(null);
  const [smsText, setSmsText] = useState("");
  const [sending, setSending] = useState(false);
  const [smsResult, setSmsResult] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/customers");
      const data = await res.json();
      if (data.ok) {
        setRows(data.customers);
        setError("");
      } else {
        setError(data.messageAr ?? "تعذر تحميل العملاء");
      }
    } catch {
      setError("تعذر الاتصال بالخادم");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefresh(() => void load());

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => `${r.name} ${r.phone} ${r.email}`.toLowerCase().includes(q));
  }, [rows, query]);

  const reachable = (ids: string[]) => ids.filter((id) => rows.find((r) => r.customerId === id)?.isActive);
  const allShownPicked = shown.length > 0 && shown.every((r) => picked.includes(r.customerId));
  const togglePick = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  // Arabic SMS fits 70 characters in a part, 67 once it is split into several.
  const parts = smsText.length === 0 ? 0 : smsText.length <= 70 ? 1 : Math.ceil(smsText.length / 67);

  async function sendSms() {
    if (!target || !smsText.trim()) return;
    setSending(true);
    try {
      const res = await fetch("/api/admin/customers/sms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerIds: target, message: smsText.trim() }),
      });
      const data = await res.json();
      setSmsResult({ ok: Boolean(data.ok), text: data.messageAr ?? (data.ok ? "تم الإرسال" : "تعذر الإرسال") });
      if (data.ok) {
        setTarget(null);
        setSmsText("");
        setPicked([]);
      }
    } catch {
      setSmsResult({ ok: false, text: "تعذر الاتصال بالخادم" });
    } finally {
      setSending(false);
    }
  }

  return (
    <Card sx={{ borderRadius: 2 }}>
      <CardContent sx={{ p: 3 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" useFlexGap spacing={2} sx={{ mb: 2 }}>
          <Typography variant="h6" fontWeight={700}>
            العملاء المسجلون ({rows.length})
          </Typography>
          <TextField
            size="small"
            placeholder="بحث بالاسم أو الجوال أو البريد"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            InputProps={{ startAdornment: (<InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>) }}
            sx={{ minWidth: 280 }}
          />
        </Stack>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {smsResult && (
          <Alert severity={smsResult.ok ? "success" : "error"} onClose={() => setSmsResult(null)} sx={{ mb: 2 }}>
            {smsResult.text}
          </Alert>
        )}
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
          <Button
            variant="contained"
            size="small"
            startIcon={<SmsIcon />}
            disabled={reachable(picked).length === 0}
            onClick={() => { setSmsResult(null); setTarget(reachable(picked)); }}
          >
            رسالة للمحددين ({reachable(picked).length})
          </Button>
          <Button
            variant="outlined"
            size="small"
            onClick={() => { setSmsResult(null); setTarget(reachable(shown.map((r) => r.customerId))); }}
            disabled={reachable(shown.map((r) => r.customerId)).length === 0}
          >
            رسالة لكل {query.trim() ? "نتائج البحث" : "العملاء"} ({reachable(shown.map((r) => r.customerId)).length})
          </Button>
          {picked.length > 0 && <Button size="small" onClick={() => setPicked([])}>إلغاء التحديد</Button>}
        </Stack>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox">
                  <Checkbox
                    size="small"
                    checked={allShownPicked}
                    indeterminate={!allShownPicked && shown.some((r) => picked.includes(r.customerId))}
                    onChange={() => setPicked(allShownPicked ? picked.filter((id) => !shown.some((r) => r.customerId === id)) : Array.from(new Set([...picked, ...shown.map((r) => r.customerId)])))}
                  />
                </TableCell>
                <TableCell />
                <TableCell>العميل</TableCell>
                <TableCell>الجوال</TableCell>
                <TableCell>البريد</TableCell>
                <TableCell>تاريخ التسجيل</TableCell>
                <TableCell>الطلبات</TableCell>
                <TableCell>المسلّمة</TableCell>
                <TableCell>إجمالي الرسوم (₪)</TableCell>
                <TableCell>آخر طلب</TableCell>
                <TableCell>الشكاوى</TableCell>
                <TableCell>الحالة</TableCell>
                <TableCell>رسالة</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.map((c) => (
                <Fragment key={c.customerId}>
                  <TableRow hover>
                    <TableCell padding="checkbox">
                      <Checkbox size="small" checked={picked.includes(c.customerId)} onChange={() => togglePick(c.customerId)} />
                    </TableCell>
                    <TableCell>
                      <IconButton size="small" onClick={() => setOpen(open === c.customerId ? null : c.customerId)}>
                        <ExpandIcon fontSize="small" sx={{ transform: open === c.customerId ? "rotate(180deg)" : "none" }} />
                      </IconButton>
                    </TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={1} alignItems="center">
                        <Avatar src={c.avatarUrl ?? undefined} sx={{ width: 32, height: 32 }}>
                          {(c.name || c.phone).slice(0, 1)}
                        </Avatar>
                        <Typography variant="body2" fontWeight={700}>{c.name || "بدون اسم"}</Typography>
                      </Stack>
                    </TableCell>
                    <TableCell dir="ltr">{c.phone}</TableCell>
                    <TableCell dir="ltr">{c.email || "—"}</TableCell>
                    <TableCell>{fmt(c.createdAt)}</TableCell>
                    <TableCell>{c.orders.total}</TableCell>
                    <TableCell>{c.orders.delivered}</TableCell>
                    <TableCell>{c.orders.spent}</TableCell>
                    <TableCell>{fmt(c.orders.lastOrderAt)}</TableCell>
                    <TableCell>{c.complaints}</TableCell>
                    <TableCell>
                      <Chip size="small" color={c.isActive ? "success" : "default"} label={c.isActive ? "نشط" : "موقوف"} />
                    </TableCell>
                    <TableCell>
                      <Tooltip title={c.isActive ? "إرسال رسالة لهذا العميل" : "العميل موقوف"}>
                        <span>
                          <IconButton size="small" color="primary" disabled={!c.isActive} onClick={() => { setSmsResult(null); setTarget([c.customerId]); }}>
                            <SmsIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell colSpan={13} sx={{ py: 0, border: open === c.customerId ? undefined : 0 }}>
                      <Collapse in={open === c.customerId} unmountOnExit>
                        <Box sx={{ py: 1.5 }}>
                          <Typography variant="body2" fontWeight={700} sx={{ mb: 0.5 }}>
                            العناوين المحفوظة ({c.addresses.length}) · ملغاة: {c.orders.cancelled}
                          </Typography>
                          {c.addresses.length === 0 && <Typography variant="body2" color="text.secondary">لا توجد عناوين محفوظة</Typography>}
                          {c.addresses.map((a, i) => (
                            <Typography key={i} variant="body2" color="text.secondary">
                              {a.label}{a.isDefault ? " (الافتراضي)" : ""}: {a.governorate} · {a.city} · {a.area} · {a.neighborhood} — {a.details}
                            </Typography>
                          ))}
                        </Box>
                      </Collapse>
                    </TableCell>
                  </TableRow>
                </Fragment>
              ))}
              {shown.length === 0 && (
                <TableRow>
                  <TableCell colSpan={13} align="center" sx={{ color: "text.secondary" }}>لا يوجد عملاء مطابقون</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>

        <Dialog open={Boolean(target)} onClose={() => !sending && setTarget(null)} fullWidth maxWidth="sm">
          <DialogTitle fontWeight={800}>
            {target?.length === 1
              ? `رسالة إلى ${rows.find((r) => r.customerId === target[0])?.name || "العميل"}`
              : `رسالة موحدة إلى ${target?.length ?? 0} عميل`}
          </DialogTitle>
          <DialogContent>
            <TextField
              autoFocus
              multiline
              minRows={4}
              fullWidth
              label="نص الرسالة"
              value={smsText}
              onChange={(e) => setSmsText(e.target.value.slice(0, 450))}
              helperText={`${smsText.length} / 450 حرف · ${parts} رسالة لكل عميل`}
              sx={{ mt: 1 }}
            />
            {smsResult && !smsResult.ok && <Alert severity="error" sx={{ mt: 1.5 }}>{smsResult.text}</Alert>}
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
              تُرسل الرسالة بنفس النص لكل من حددتهم، ولا تُرسل للعملاء الموقوفين. راجع النص جيداً قبل الإرسال.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setTarget(null)} disabled={sending}>تراجع</Button>
            <Button variant="contained" onClick={() => void sendSms()} disabled={sending || !smsText.trim()}>
              {sending ? "جارٍ الإرسال..." : `إرسال إلى ${target?.length ?? 0}`}
            </Button>
          </DialogActions>
        </Dialog>
      </CardContent>
    </Card>
  );
}
