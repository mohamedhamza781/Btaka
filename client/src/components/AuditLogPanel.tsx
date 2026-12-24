import { useState } from "react";
import {
  Card,
  CardContent,
  Chip,
  InputAdornment,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { Search as SearchIcon } from "@mui/icons-material";
import { auditActionAr } from "../utils/arabic-labels.ts";

export interface AuditEntryView {
  entryId: string;
  actorId: string;
  actionType: string;
  targetEntityId: string;
  occurredAt: string;
}

interface Lookups {
  staffUsers?: Array<{ staffId: string; email: string; fullName?: string; roleName: string }>;
  orders?: Array<{ orderId: string; parcelBrief?: string }>;
  couriers?: Array<{ courierId: string; name: string }>;
  merchants?: Array<{ merchantId: string; name: string }>;
}

function actorLabel(actorId: string, lookups: Lookups): string {
  if (actorId === "staff_ops") return "فريق العمليات / الإدارة";
  if (actorId === "admin") return "مدير النظام";
  if (actorId === "system") return "النظام الآلي";
  const staff = lookups.staffUsers?.find((s) => s.staffId === actorId);
  return staff ? `${staff.fullName?.trim() || staff.email} (${staff.roleName})` : actorId;
}

function targetLabel(targetId: string, lookups: Lookups): string {
  const order = lookups.orders?.find((o) => o.orderId === targetId);
  if (order) return `طرد (${order.parcelBrief || "—"})`;
  const courier = lookups.couriers?.find((c) => c.courierId === targetId);
  if (courier) return `مندوب: ${courier.name}`;
  const merchant = lookups.merchants?.find((m) => m.merchantId === targetId);
  if (merchant) return `متجر: ${merchant.name}`;
  if (targetId.startsWith("ord_") || targetId.startsWith("b2b_")) return `طلب (${targetId})`;
  if (targetId.startsWith("drv_")) return `مندوب (${targetId})`;
  if (targetId.startsWith("merch_")) return `متجر (${targetId})`;
  if (targetId.startsWith("cmp_")) return `شكوى (${targetId})`;
  if (targetId.startsWith("ref_")) return `طلب استرداد (${targetId})`;
  return targetId;
}

/** Read-only log of who did what and when, with Arabic action names. */
export function AuditLogPanel({ entries, lookups }: { entries: AuditEntryView[]; lookups: Lookups }) {
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const rows = entries.filter(
    (e) =>
      !q ||
      actorLabel(e.actorId, lookups).toLowerCase().includes(q) ||
      auditActionAr(e.actionType).toLowerCase().includes(q) ||
      targetLabel(e.targetEntityId, lookups).toLowerCase().includes(q) ||
      e.targetEntityId.toLowerCase().includes(q),
  );

  return (
    <Card sx={{ borderRadius: 2 }}>
      <CardContent sx={{ p: 3 }}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          justifyContent="space-between"
          alignItems={{ xs: "stretch", sm: "center" }}
          spacing={2}
          sx={{ mb: 2.5 }}
        >
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Typography variant="h6" fontWeight={700}>
              سجل التدقيق
            </Typography>
            <Chip label="للقراءة فقط" size="small" color="primary" variant="outlined" />
          </Stack>
          <TextField
            size="small"
            placeholder="بحث بالمنفذ أو العملية..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" color="action" />
                  </InputAdornment>
                ),
              },
            }}
          />
        </Stack>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>المنفّذ</TableCell>
                <TableCell>العملية</TableCell>
                <TableCell>السجل المستهدف</TableCell>
                <TableCell align="left">الوقت</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((e) => (
                <TableRow key={e.entryId} hover>
                  <TableCell>{actorLabel(e.actorId, lookups)}</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>{auditActionAr(e.actionType)}</TableCell>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>{targetLabel(e.targetEntityId, lookups)}</TableCell>
                  <TableCell align="left" sx={{ whiteSpace: "nowrap" }}>
                    {new Date(e.occurredAt).toLocaleString("ar-EG")}
                  </TableCell>
                </TableRow>
              ))}
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} align="center" sx={{ py: 4, color: "text.secondary" }}>
                    لا توجد سجلات تدقيق مطابقة.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </CardContent>
    </Card>
  );
}
