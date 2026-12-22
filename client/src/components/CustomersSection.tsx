import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert, Avatar, Box, Card, CardContent, Chip, Collapse, IconButton, InputAdornment, Stack, Table, TableBody,
  TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import { ExpandMore as ExpandIcon, Search as SearchIcon } from "@mui/icons-material";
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
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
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
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.map((c) => (
                <Fragment key={c.customerId}>
                  <TableRow hover>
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
                  </TableRow>
                  <TableRow>
                    <TableCell colSpan={11} sx={{ py: 0, border: open === c.customerId ? undefined : 0 }}>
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
                  <TableCell colSpan={11} align="center" sx={{ color: "text.secondary" }}>لا يوجد عملاء مطابقون</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </CardContent>
    </Card>
  );
}
