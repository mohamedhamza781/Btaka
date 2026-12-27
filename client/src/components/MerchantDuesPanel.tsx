import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControl,
  InputLabel, MenuItem, Select, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  TextField, Typography,
} from "@mui/material";
import { PaymentReceiptSection, type OrderPaymentInfo } from "./PaymentReceiptPreview.tsx";
import { Segmented } from "./Segmented.tsx";
import { UploadFileOutlined as UploadIcon } from "@mui/icons-material";
import { readReceiptFileAsDataUrl } from "../utils/imageReceipt.ts";
import { downloadExcel, downloadWord, printPdf, type ExportDoc } from "../utils/export-table.ts";
import { orderStatusAr } from "../utils/arabic-labels.ts";
import { useLiveRefresh } from "../hooks/useLiveRefresh.ts";

interface DuesRow {
  orderId: string;
  trackingNumber: string;
  merchantId: string | null;
  partyType?: "B2B" | "B2C";
  returned?: boolean;
  merchantName: string;
  createdAt: string;
  status: string;
  parcelBrief?: string;
  recipientName?: string;
  feeAmount: number;
  failureReason: string | null;
  returnStage: string | null;
  payment: (OrderPaymentInfo & { status?: "PENDING_REVIEW" | "CONFIRMED" | "REJECTED" }) | null;
  paidConfirmed: number;
  returnCharge?: number | null;
  courierName?: string | null;
  courierReturnFee?: number | null;
  refund: {
    refundId: string;
    status: string;
    amount: number | null;
    note: string | null;
    payoutTo?: string | null;
    transferredAt?: string | null;
    transferReceiptUrl?: string | null;
  } | null;
}

interface MerchantOption {
  merchantId: string;
  name: string;
  settlementOwed?: number;
  paidTotal?: number;
  balanceDue?: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const PAY_LABEL = { PENDING_REVIEW: "بانتظار الاعتماد", CONFIRMED: "مسدد", REJECTED: "الإشعار مرفوض" } as const;
const REFUND_LABEL: Record<string, string> = { PENDING_REVIEW: "بانتظار اعتماد المالية", APPROVED: "معتمد", REJECTED: "مرفوض" };
const isReturn = (r: DuesRow) => Boolean(r.returned) || r.status === "DELIVERY_FAILED" || Boolean(r.returnStage);
const live = (r: DuesRow) => r.status !== "CANCELLED" || Boolean(r.refund);

/** What stores and customers owe order by order: the transfer notices they sent, their approval, and the settlement of returned parcels. */
export function MerchantDuesPanel({ merchants }: { merchants: MerchantOption[] }) {
  const [merchantId, setMerchantId] = useState("");
  const [rows, setRows] = useState<DuesRow[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [onlyReturns, setOnlyReturns] = useState(false);
  const [party, setParty] = useState<"ALL" | "B2B" | "B2C">("ALL");
  const [noticeFor, setNoticeFor] = useState<DuesRow | null>(null);
  const [settleFor, setSettleFor] = useState<DuesRow | null>(null);
  const [deduction, setDeduction] = useState("0");
  // Finance's decision on a refund Operations already proposed: the deduction can still be changed here.
  const [decideFor, setDecideFor] = useState<DuesRow | null>(null);
  // Sending the refund: the customer's number, and the transfer notice finance uploads for them.
  const [transferFor, setTransferFor] = useState<DuesRow | null>(null);
  const [transferReceipt, setTransferReceipt] = useState("");
  const [transferFile, setTransferFile] = useState("");
  const [decideDeduction, setDecideDeduction] = useState("0");
  const [decideCourierFee, setDecideCourierFee] = useState("");
  // Changing the courier's fee for a returned parcel after the decision.
  const [feeFor, setFeeFor] = useState<DuesRow | null>(null);
  const [feeValue, setFeeValue] = useState("");
  // Asking a store that had not paid for a returned parcel to pay for the trip.
  const [chargeFor, setChargeFor] = useState<DuesRow | null>(null);
  const [chargeValue, setChargeValue] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const query = new URLSearchParams();
      if (merchantId) query.set("merchantId", merchantId);
      if (party !== "ALL") query.set("party", party);
      const url = `/api/admin/merchant-dues${query.size ? `?${query}` : ""}`;
      const data = await (await fetch(url)).json();
      if (data.ok) {
        setRows(data.rows);
        setError("");
      } else setError(data.messageAr ?? "تعذر تحميل الاستحقاقات");
    } catch {
      setError("تعذر الاتصال بالخادم");
    }
  }, [merchantId, party]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefresh(() => void load());

  const shown = useMemo(
    () =>
      rows
        .filter((r) => !onlyReturns || isReturn(r))
        .filter((r) => !onlyOpen || r.payment?.status !== "CONFIRMED" || isReturn(r) || r.refund?.status === "PENDING_REVIEW"),
    [rows, onlyOpen, onlyReturns],
  );

  const totals = useMemo(() => {
    const counted = rows.filter(live);
    const fees = counted.reduce((s, r) => s + r.feeAmount, 0);
    const confirmed = rows.reduce((s, r) => s + r.paidConfirmed, 0);
    const pending = rows
      .filter((r) => r.payment?.status === "PENDING_REVIEW")
      .reduce((s, r) => s + (r.payment?.amount ?? 0), 0);
    const refunded = rows.reduce((s, r) => s + (r.refund && r.refund.status !== "REJECTED" ? r.refund.amount ?? 0 : 0), 0);
    return {
      fees: round2(fees),
      confirmed: round2(confirmed),
      pending: round2(pending),
      refunded: round2(refunded),
      unpaid: round2(Math.max(0, fees - confirmed + refunded)),
    };
  }, [rows]);

  const merchant = merchants.find((m) => m.merchantId === merchantId);

  async function post(url: string, body: unknown): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      setMessage(data.messageAr ?? (data.ok ? "تم" : "تعذر التنفيذ"));
      await load();
      return Boolean(data.ok);
    } catch {
      setMessage("تعذر الاتصال بالخادم");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const paidOf = (r: DuesRow) => r.paidConfirmed;
  const settleInvalid = settleFor
    ? !Number.isFinite(Number(deduction)) || Number(deduction) < 0 || Number(deduction) > paidOf(settleFor)
    : false;

  function exportDoc(): ExportDoc {
    const body = shown.map((r) => {
      const kept = r.refund && r.refund.status !== "REJECTED" && r.refund.amount !== null ? round2(r.paidConfirmed - r.refund.amount) : null;
      return [
        r.trackingNumber,
        merchantId ? "" : r.merchantName,
        r.createdAt ? new Date(r.createdAt).toLocaleDateString("ar-PS") : "",
        orderStatusAr(r.status),
        r.feeAmount,
        r.payment ? PAY_LABEL[r.payment.status ?? "PENDING_REVIEW"] : "لا يوجد إشعار",
        r.paidConfirmed,
        r.refund && r.refund.amount !== null ? r.refund.amount : "",
        kept ?? "",
        r.refund ? REFUND_LABEL[r.refund.status] ?? r.refund.status : "",
      ];
    });
    const sumAt = (i: number) => round2(body.reduce((s, row) => s + (typeof row[i] === "number" ? Number(row[i]) : 0), 0));
    return {
      title: "استحقاقات المتاجر والزبائن — بتكه",
      subtitle: merchant ? `المتجر: ${merchant.name}` : party === "B2C" ? "الزبائن" : party === "B2B" ? "كل المتاجر" : "المتاجر والزبائن",
      summary: [
        ["إجمالي رسوم التوصيل (₪)", totals.fees],
        ["المسدد والمعتمد (₪)", totals.confirmed],
        ["بانتظار اعتماد الإشعارات (₪)", totals.pending],
        ["المسترجع للمتاجر (₪)", totals.refunded],
        ["المتبقي على المتاجر (₪)", totals.unpaid],
      ],
      columns: [
        { header: "رقم التتبع", width: 20 },
        { header: "المتجر / الزبون", width: 20 },
        { header: "التاريخ", width: 14 },
        { header: "الحالة", width: 16 },
        { header: "رسوم التوصيل (₪)", numeric: true, width: 16 },
        { header: "إشعار الدفع", width: 18 },
        { header: "المسدد المعتمد (₪)", numeric: true, width: 16 },
        { header: "يُرجع (₪)", numeric: true, width: 12 },
        { header: "يُخصم (₪)", numeric: true, width: 12 },
        { header: "حالة الاسترجاع", width: 20 },
      ],
      rows: body,
      totals: ["الإجمالي", "", "", `${body.length} طلب`, sumAt(4), "", sumAt(6), sumAt(7), sumAt(8), ""],
    };
  }
  const file = `batka-dues${merchant ? `-${merchant.name}` : ""}`;

  return (
    <Stack spacing={2.5}>
      <Card sx={{ borderRadius: 2 }}>
        <CardContent sx={{ p: 2.5 }}>
          <Typography variant="h6" fontWeight={800} gutterBottom>
            استحقاقات المتاجر والزبائن وإشعارات الدفع
          </Typography>
          <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} alignItems={{ md: "center" }} flexWrap="wrap" useFlexGap>
            <Segmented
              value={party}
              options={[{ value: "ALL", label: "الكل" }, { value: "B2B", label: "المتاجر" }, { value: "B2C", label: "الزبائن" }]}
              onChange={(v) => { setParty(v as "ALL" | "B2B" | "B2C"); if (v === "B2C") setMerchantId(""); }}
            />
            {party !== "B2C" && (
            <FormControl size="small" sx={{ minWidth: 240 }}>
              <InputLabel>المتجر</InputLabel>
              <Select label="المتجر" value={merchantId} onChange={(e) => setMerchantId(e.target.value)}>
                <MenuItem value="">كل المتاجر</MenuItem>
                {merchants.map((m) => (
                  <MenuItem key={m.merchantId} value={m.merchantId}>{m.name}</MenuItem>
                ))}
              </Select>
            </FormControl>
            )}
            <Button size="small" variant={onlyReturns ? "contained" : "outlined"} color="warning" onClick={() => setOnlyReturns((v) => !v)}>
              المرتجعات فقط
            </Button>
            <Button size="small" variant={onlyOpen ? "contained" : "outlined"} onClick={() => setOnlyOpen((v) => !v)}>
              المفتوحة فقط (غير مسددة أو مرتجعة)
            </Button>
            <Box sx={{ flex: 1 }} />
            <Button size="small" variant="outlined" disabled={!shown.length} onClick={() => downloadExcel(file, exportDoc())}>تصدير Excel</Button>
            <Button size="small" variant="outlined" disabled={!shown.length} onClick={() => downloadWord(file, exportDoc())}>تصدير Word</Button>
            <Button size="small" variant="contained" disabled={!shown.length} onClick={() => printPdf(exportDoc())}>تصدير PDF</Button>
          </Stack>
        </CardContent>
      </Card>

      <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
        {[
          ["رسوم التوصيل", totals.fees, "primary.main"],
          ["مسدد ومعتمد", totals.confirmed, "success.main"],
          ["بانتظار اعتماد الإشعار", totals.pending, "warning.main"],
          ["مسترجع للمتاجر", totals.refunded, "info.main"],
          ["المتبقي على المتاجر", totals.unpaid, "error.main"],
        ].map(([label, value, color]) => (
          <Card key={String(label)} variant="outlined" sx={{ borderRadius: 2, minWidth: 160, flex: "1 1 160px" }}>
            <CardContent sx={{ p: 1.75, "&:last-child": { pb: 1.75 } }}>
              <Typography variant="caption" color="text.secondary">{label}</Typography>
              <Typography variant="h6" fontWeight={900} sx={{ color: String(color) }}>{String(value)} ₪</Typography>
            </CardContent>
          </Card>
        ))}
      </Stack>
      {merchant && typeof merchant.balanceDue === "number" && (
        <Alert severity="info" sx={{ borderRadius: 2 }}>
          رصيد {merchant.name} في دفتر الحسابات: مستحق {merchant.settlementOwed ?? 0} ₪ · سُدّد {merchant.paidTotal ?? 0} ₪ · الباقي {merchant.balanceDue} ₪
        </Alert>
      )}
      {message && <Alert severity="info" onClose={() => setMessage("")}>{message}</Alert>}
      {error && <Alert severity="error">{error}</Alert>}

      <Card sx={{ borderRadius: 2 }}>
        <CardContent sx={{ p: 2 }}>
          <TableContainer>
            <Table size="small" sx={{ minWidth: 980 }}>
              <TableHead>
                <TableRow>
                  <TableCell>الطلب</TableCell>
                  {!merchantId && <TableCell>المتجر / الزبون</TableCell>}
                  <TableCell>الحالة</TableCell>
                  <TableCell>رسوم التوصيل</TableCell>
                  <TableCell>إشعار الدفع</TableCell>
                  <TableCell>المرتجع: يُرجع / يُخصم</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {shown.map((r) => {
                  const refundAmount = r.refund && r.refund.status !== "REJECTED" ? r.refund.amount : null;
                  const kept = refundAmount !== null && refundAmount !== undefined ? round2(r.paidConfirmed - refundAmount) : null;
                  return (
                    <TableRow key={r.orderId} hover>
                      <TableCell>
                        <Typography variant="body2" fontWeight={800}>{r.trackingNumber}</Typography>
                        <Typography variant="caption" color="text.secondary">
                          {r.createdAt ? new Date(r.createdAt).toLocaleDateString("ar-PS") : ""}{r.recipientName ? ` · ${r.recipientName}` : ""}
                        </Typography>
                      </TableCell>
                      {!merchantId && (
                        <TableCell>
                          {r.merchantName}
                          <Typography variant="caption" color="text.secondary" display="block">
                            {r.partyType === "B2C" ? "زبون" : "متجر"}
                          </Typography>
                        </TableCell>
                      )}
                      <TableCell>
                        <Chip size="small" label={isReturn(r) ? `مرتجع · ${orderStatusAr(r.status)}` : orderStatusAr(r.status)} color={isReturn(r) ? "error" : r.status === "DELIVERED" ? "success" : "default"} />
                      </TableCell>
                      <TableCell sx={{ fontWeight: 700 }}>{r.feeAmount} ₪</TableCell>
                      <TableCell>
                        {r.payment ? (
                          <Stack spacing={0.5} alignItems="flex-start">
                            <Chip
                              size="small"
                              color={r.payment.status === "CONFIRMED" ? "success" : r.payment.status === "REJECTED" ? "error" : "warning"}
                              label={`${PAY_LABEL[r.payment.status ?? "PENDING_REVIEW"]} · ${r.payment.amount} ₪`}
                            />
                            <Button size="small" onClick={() => setNoticeFor(r)}>
                              {r.payment.status === "PENDING_REVIEW" ? "عرض الإشعار واعتماده" : "عرض الإشعار"}
                            </Button>
                          </Stack>
                        ) : (
                          <Typography variant="caption" color="text.secondary">لم يرفع المتجر إشعاراً</Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        {isReturn(r) || r.refund ? (
                          r.refund ? (
                            <Stack spacing={0.25}>
                              <Typography variant="body2" fontWeight={700}>
                                {refundAmount !== null && refundAmount !== undefined
                                  ? `يُرجع ${refundAmount} ₪ · يُخصم ${kept} ₪`
                                  : "المبلغ بانتظار تحديد المالية"}
                              </Typography>
                              <Typography variant="caption" color="text.secondary">{REFUND_LABEL[r.refund.status] ?? r.refund.status}</Typography>
                              {r.refund.status === "APPROVED" && (
                                r.refund.transferredAt ? (
                                  <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
                                    <Chip size="small" color="success" label={`تم التحويل إلى ${r.refund.payoutTo ?? ""}`} />
                                    {r.refund.transferReceiptUrl && (
                                      <Button size="small" component="a" href={r.refund.transferReceiptUrl} target="_blank" rel="noopener noreferrer">
                                        إشعار التحويل
                                      </Button>
                                    )}
                                  </Stack>
                                ) : r.refund.payoutTo ? (
                                  <Typography variant="caption" fontWeight={800} color="primary" dir="ltr" sx={{ textAlign: "right" }}>
                                    رقم التحويل: {r.refund.payoutTo}
                                  </Typography>
                                ) : (
                                  <Typography variant="caption" color="warning.main" fontWeight={700}>
                                    بانتظار أن يُدخل العميل رقم التحويل
                                  </Typography>
                                )
                              )}
                            </Stack>
                          ) : r.returnCharge != null ? (
                            r.payment?.status === "CONFIRMED" ? (
                              <Chip size="small" color="success" label={`حُصّل ${r.returnCharge} ₪ عن المرتجع`} />
                            ) : (
                              <Typography variant="caption" color="warning.main" fontWeight={700}>
                                {r.payment?.status === "PENDING_REVIEW" ? `وصل إشعار ${r.returnCharge} ₪ — راجعه` : `طُلب ${r.returnCharge} ₪ من المتجر — بانتظار إشعاره`}
                              </Typography>
                            )
                          ) : r.paidConfirmed > 0 ? (
                            <Typography variant="caption" color="warning.main" fontWeight={700}>مسدد {r.paidConfirmed} ₪ — حدّد المخصوم والمُرجع</Typography>
                          ) : (
                            <Typography variant="caption" color="text.secondary">غير مسدد — لا استرجاع</Typography>
                          )
                        ) : (
                          <Typography variant="caption" color="text.secondary">—</Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                          {isReturn(r) && r.status === "DELIVERY_FAILED" && (
                            <Button size="small" variant="contained" color="warning" disabled={busy}
                              onClick={() => { setSettleFor(r); setDeduction("0"); }}>
                              تسوية المرتجع
                            </Button>
                          )}
                          {isReturn(r) && r.paidConfirmed === 0 && !r.refund && r.payment?.status !== "PENDING_REVIEW" && r.payment?.status !== "CONFIRMED" && (
                            <Button size="small" variant="outlined" color="warning" disabled={busy}
                              onClick={() => { setChargeFor(r); setChargeValue(r.returnCharge == null ? "" : String(r.returnCharge)); }}>
                              {r.returnCharge == null ? "طلب مبلغ المرتجع من المتجر" : `المطلوب ${r.returnCharge} ₪ — تعديل`}
                            </Button>
                          )}
                          {isReturn(r) && r.courierName && (
                            <Button size="small" variant="outlined" disabled={busy}
                              onClick={() => { setFeeFor(r); setFeeValue(r.courierReturnFee == null ? "" : String(r.courierReturnFee)); }}>
                              {r.courierReturnFee == null ? "تحديد أجرة المندوب" : `أجرة المندوب ${r.courierReturnFee} ₪ — تعديل`}
                            </Button>
                          )}
                          {r.refund?.status === "APPROVED" && !r.refund.transferredAt && (
                            <Button size="small" variant="contained" color="success" disabled={busy || !r.refund.payoutTo}
                              onClick={() => { setTransferFor(r); setTransferReceipt(""); setTransferFile(""); }}>
                              تسجيل التحويل ورفع الإشعار
                            </Button>
                          )}
                          {r.refund?.status === "PENDING_REVIEW" && (
                            <>
                              <Button size="small" variant="contained" disabled={busy}
                                onClick={() => {
                                  setDecideFor(r);
                                  setDecideCourierFee(r.courierReturnFee == null ? "" : String(r.courierReturnFee));
                                  // Operations' proposal is the whole deduction; the platform's share is what is left after the courier's fee.
                                  const proposed = r.refund!.amount === null ? 0 : round2(r.paidConfirmed - r.refund!.amount);
                                  setDecideDeduction(String(Math.max(0, round2(proposed - (r.courierName ? (r.courierReturnFee ?? 0) : 0)))));
                                }}>
                                قبول وخصم
                              </Button>
                              <Button size="small" color="error" disabled={busy}
                                onClick={() => void post(`/api/admin/refunds/${r.refund!.refundId}/decision`, { status: "REJECTED" })}>
                                رفض
                              </Button>
                            </>
                          )}
                        </Stack>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {shown.length === 0 && (
                  <TableRow><TableCell colSpan={merchantId ? 6 : 7} align="center" sx={{ py: 4 }}>لا توجد طلبات.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      <Dialog open={Boolean(noticeFor)} onClose={() => setNoticeFor(null)} fullWidth maxWidth="sm">
        <DialogTitle fontWeight={800}>إشعار الدفع — {noticeFor?.trackingNumber}</DialogTitle>
        <DialogContent>
          {noticeFor && (
            <PaymentReceiptSection
              payment={noticeFor.payment}
              trackingNumber={noticeFor.trackingNumber}
              orderId={noticeFor.orderId}
              onDecided={(msg) => { setNoticeFor(null); setMessage(msg); void load(); }}
            />
          )}
        </DialogContent>
        <DialogActions><Button onClick={() => setNoticeFor(null)}>إغلاق</Button></DialogActions>
      </Dialog>

      <Dialog open={Boolean(transferFor)} onClose={() => setTransferFor(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>تحويل المسترجع — {transferFor?.trackingNumber}</DialogTitle>
        <DialogContent>
          {transferFor?.refund && (
            <Stack spacing={1.5} sx={{ mt: 0.5 }}>
              <Typography variant="body2">
                حوّل <strong>{transferFor.refund.amount ?? 0} ₪</strong> إلى <strong dir="ltr">{transferFor.refund.payoutTo}</strong>، ثم أرفق إشعار التحويل ليصل العميل.
              </Typography>
              <Button component="label" variant="outlined" startIcon={<UploadIcon />}>
                {transferFile ? `تم إرفاق الإشعار: ${transferFile}` : "إرفاق صورة إشعار التحويل"}
                <input
                  type="file"
                  hidden
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    try {
                      setTransferReceipt(await readReceiptFileAsDataUrl(file));
                      setTransferFile(file.name);
                    } catch {
                      setMessage("يرجى اختيار صورة صالحة للإشعار");
                    }
                  }}
                />
              </Button>
              {transferReceipt && (
                <Box component="img" src={transferReceipt} alt="إشعار التحويل" sx={{ maxHeight: 140, objectFit: "contain", borderRadius: 1.5, border: "1px solid #E2E8F0" }} />
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTransferFor(null)}>تراجع</Button>
          <Button variant="contained" color="success" disabled={busy || !transferReceipt}
            onClick={() => {
              const target = transferFor;
              setTransferFor(null);
              if (target?.refund) void post(`/api/admin/refunds/${target.refund.refundId}/transfer`, { receiptUrl: transferReceipt });
            }}>
            تأكيد التحويل وإشعار العميل
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(decideFor)} onClose={() => setDecideFor(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>قرار الاسترجاع — {decideFor?.trackingNumber}</DialogTitle>
        <DialogContent>
          {decideFor && (() => {
            const paid = decideFor.paidConfirmed;
            // The deduction covers the courier's fee and the platform's share; the rest goes back to the payer.
            const share = Number(decideDeduction);
            const courierPart = decideFor.courierName ? Number(decideCourierFee) || 0 : 0;
            const kept = round2(share + courierPart);
            const invalid = !Number.isFinite(share) || share < 0 || kept >= paid;
            return (
              <Stack spacing={1.5} sx={{ mt: 0.5 }}>
                <Typography variant="body2" color="text.secondary">
                  المدفوع <strong>{paid} ₪</strong>. {decideFor.refund?.amount == null ? "لم تقترح العمليات خصماً." : `اقتراح العمليات للخصم: ${round2(paid - decideFor.refund.amount)} ₪.`} حدّد الخصم والباقي يُرجع.
                </Typography>
                {decideFor.courierName && (
                  <TextField type="number" label={`أجرة المندوب ${decideFor.courierName} عن المرتجع (₪)`} value={decideCourierFee} autoFocus
                    error={decideCourierFee.trim() === "" || !(Number(decideCourierFee) >= 0)}
                    helperText="تُخصم من المدفوع وتُضاف لمحفظته، وتحل محل أجرته القديمة"
                    onChange={(e) => setDecideCourierFee(e.target.value)} slotProps={{ htmlInput: { min: 0, step: "0.5" } }} />
                )}
                <TextField type="number" label="حصة المنصة المخصومة (₪)" value={decideDeduction} error={invalid}
                  autoFocus={!decideFor.courierName}
                  helperText={invalid ? `الخصم الكلي (${kept} ₪) يجب أن يكون أقل من المدفوع ${paid} ₪` : "تُخصم أيضاً من المدفوع وتدخل دخلاً للمنصة"}
                  onChange={(e) => setDecideDeduction(e.target.value)} slotProps={{ htmlInput: { min: 0, max: paid, step: "0.5" } }} />
                <Stack direction="row" justifyContent="space-between" sx={{ px: 1.5 }}>
                  <Typography variant="body2" color="text.secondary">إجمالي المخصوم (المندوب + المنصة)</Typography>
                  <Typography variant="body2" fontWeight={800}>{invalid ? "—" : `${kept} ₪`}</Typography>
                </Stack>
                <Stack direction="row" justifyContent="space-between" sx={{ bgcolor: "#F8FAFC", borderRadius: 2, px: 1.5, py: 1 }}>
                  <Typography variant="body2" fontWeight={700}>يُرجع</Typography>
                  <Typography variant="body2" fontWeight={900} color="primary">{invalid ? "—" : `${round2(paid - kept)} ₪`}</Typography>
                </Stack>
              </Stack>
            );
          })()}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDecideFor(null)}>تراجع</Button>
          <Button variant="contained" disabled={busy || !decideFor || !Number.isFinite(Number(decideDeduction)) || Number(decideDeduction) < 0 || round2(Number(decideDeduction) + (decideFor.courierName ? Number(decideCourierFee) || 0 : 0)) >= decideFor.paidConfirmed || (Boolean(decideFor.courierName) && (decideCourierFee.trim() === "" || !(Number(decideCourierFee) >= 0)))}
            onClick={() => {
              const target = decideFor;
              setDecideFor(null);
              if (target?.refund) void post(`/api/admin/refunds/${target.refund.refundId}/decision`, { status: "APPROVED", amount: round2(target.paidConfirmed - Number(decideDeduction) - (target.courierName ? Number(decideCourierFee) || 0 : 0)), ...(target.courierName ? { courierFee: Number(decideCourierFee) } : {}) });
            }}>
            قبول وخصم
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(chargeFor)} onClose={() => setChargeFor(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>مبلغ المرتجع المطلوب — {chargeFor?.trackingNumber}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              المتجر لم يدفع عن هذا الطرد. حدّد المبلغ المطلوب منه عن رحلة المرتجع، فيصله إشعار ويرفع إشعار التحويل، ثم تراجعه من هنا وتعتمده.
            </Typography>
            <TextField type="number" label="المبلغ المطلوب (₪)" value={chargeValue} autoFocus
              error={chargeValue.trim() === "" || !(Number(chargeValue) > 0)}
              onChange={(e) => setChargeValue(e.target.value)} slotProps={{ htmlInput: { min: 0, step: "0.5" } }} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setChargeFor(null)}>تراجع</Button>
          <Button variant="contained" disabled={busy || !(Number(chargeValue) > 0)}
            onClick={() => {
              const target = chargeFor;
              setChargeFor(null);
              if (target) void post(`/api/admin/orders/${encodeURIComponent(target.orderId)}/return-charge`, { amount: Number(chargeValue) });
            }}>
            إرسال الطلب للمتجر
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(feeFor)} onClose={() => setFeeFor(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>أجرة المندوب عن المرتجع — {feeFor?.trackingNumber}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              المندوب <strong>{feeFor?.courierName}</strong>. الأجرة الجديدة تحل محل القديمة وتنعكس على استحقاقاته والتقارير المالية.
            </Typography>
            <TextField type="number" label="الأجرة (₪)" value={feeValue} autoFocus
              error={feeValue.trim() === "" || !(Number(feeValue) >= 0)}
              onChange={(e) => setFeeValue(e.target.value)} slotProps={{ htmlInput: { min: 0, step: "0.5" } }} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setFeeFor(null)}>تراجع</Button>
          <Button variant="contained" disabled={busy || feeValue.trim() === "" || !(Number(feeValue) >= 0)}
            onClick={() => {
              const target = feeFor;
              setFeeFor(null);
              if (target) void post(`/api/admin/orders/${encodeURIComponent(target.orderId)}/return-courier-fee`, { courierFee: Number(feeValue) });
            }}>
            حفظ الأجرة
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(settleFor)} onClose={() => setSettleFor(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>تسوية مرتجع — {settleFor?.trackingNumber}</DialogTitle>
        <DialogContent>
          {settleFor && settleFor.paidConfirmed > 0 ? (
            <Stack spacing={1.5} sx={{ mt: 0.5 }}>
              <Typography variant="body2" color="text.secondary">
                سدّد المتجر <strong>{settleFor.paidConfirmed} ₪</strong>. حدّد كم تخصم مقابل رحلة المرتجع، والباقي يُرجع للمتجر.
              </Typography>
              <TextField type="number" label="المخصوم (₪)" value={deduction} error={settleInvalid} autoFocus
                helperText={settleInvalid ? `أدخل مبلغاً بين 0 و${settleFor.paidConfirmed}` : undefined}
                onChange={(e) => setDeduction(e.target.value)} slotProps={{ htmlInput: { min: 0, max: settleFor.paidConfirmed, step: "0.5" } }} />
              <Stack direction="row" justifyContent="space-between" sx={{ bgcolor: "#F8FAFC", borderRadius: 2, px: 1.5, py: 1 }}>
                <Typography variant="body2" fontWeight={700}>يُرجع للمتجر</Typography>
                <Typography variant="body2" fontWeight={900} color="primary">
                  {settleInvalid ? "—" : `${round2(settleFor.paidConfirmed - Number(deduction))} ₪`}
                </Typography>
              </Stack>
            </Stack>
          ) : (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              لم يسدد المتجر هذا الطلب، فلا يوجد مبلغ يُرجع. سيُسجَّل الطرد كمُعاد للمتجر.
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSettleFor(null)}>تراجع</Button>
          <Button variant="contained" color="warning" disabled={busy || (Boolean(settleFor?.paidConfirmed) && settleInvalid)}
            onClick={() => {
              const target = settleFor;
              setSettleFor(null);
              if (target) void post(`/api/admin/orders/${encodeURIComponent(target.orderId)}/return-to-sender`, target.paidConfirmed > 0 ? { deduction: Number(deduction) } : {});
            }}>
            تأكيد التسوية
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
