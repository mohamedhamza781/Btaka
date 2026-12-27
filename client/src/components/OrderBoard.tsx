import { useState, type ReactNode } from "react";
import {
  Avatar, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControl, InputLabel, List, ListItemButton, ListItemText, MenuItem, Select, Stack, Step, StepLabel, Stepper, Tab, Tabs, TextField, Typography,
} from "@mui/material";
import { PaymentReceiptBadge, type OrderPaymentInfo } from "./PaymentReceiptPreview.tsx";
import { OrderRatingSummary, type OrderRatingView } from "./OrderRatingSummary.tsx";
import { ManualOrderDialog } from "./ManualOrderDialog.tsx";
import { useNotify } from "./NotificationProvider.tsx";
import type { SortingHubItem } from "./SortingHubsCard.tsx";
import { RETURNED_CANCELLED_AR, isReturnedParcel } from "../utils/arabic-labels.ts";

export interface BoardOrder {
  orderId: string;
  trackingNumber: string;
  orderType?: string;
  serviceType?: string;
  sortingStage?: string | null;
  sortingHub?: string | null;
  merchantName?: string | null;
  senderName?: string;
  senderAddress?: { area?: string; details?: string } | null;
  recipient?: { name?: string; phone?: string; address?: { area?: string; details?: string } | null } | null;
  parcelBrief?: string;
  quote?: { feeAmount: number } | null;
  payment?: OrderPaymentInfo | null;
  status: string;
  opsStatus?: string;
  courierAccept?: string;
  cancelRequest?: string | null;
  courierId?: string | null;
  assignedCourierName?: string | null;
  assignedCourierAvatar?: string | null;
  assignedCourierVehicle?: string | null;
  /** What the courier who carried it from the store to the sorting point earned. */
  pickupLegFee?: number | null;
  failureReason?: string | null;
  etaMinutes?: number | null;
  rating?: OrderRatingView | null;
}

export interface BoardCourier {
  courierId: string;
  name: string;
  zone: string;
  isActive?: boolean;
  isAvailable?: boolean;
  activeTaskCount?: number;
}

/** The area and what the sender typed after it (a bank, a street, a landmark), e.g. "الرمال — بنك فلسطين". */
const place = (address?: { area?: string; details?: string } | null) =>
  [address?.area, address?.details].map((v) => v?.trim()).filter(Boolean).join(" — ") || "—";

type Stage = "approve" | "assign" | "accept" | "delivering" | "done" | "closed";

const STAGES: Array<{ id: Stage; label: string }> = [
  { id: "approve", label: "بانتظار الموافقة" },
  { id: "assign", label: "بانتظار مندوب" },
  { id: "accept", label: "بانتظار قبول المندوب" },
  { id: "delivering", label: "قيد التوصيل" },
  { id: "done", label: "تم التسليم" },
  { id: "closed", label: "ملغاة ومتعذرة" },
];
const STEPS = ["الموافقة", "تعيين مندوب", "قبول المندوب", "التوصيل", "التسليم"];
const STEP_OF: Record<Stage, number> = { approve: 0, assign: 1, accept: 2, delivering: 3, done: 5, closed: 0 };

/** The single next thing an order is waiting for. */
function stageOf(order: BoardOrder): Stage {
  if (["CANCELLED", "DELIVERY_FAILED", "RETURNED_TO_SENDER"].includes(order.status)) return "closed";
  if (order.opsStatus === "REJECTED") return "closed";
  if (order.status === "DELIVERED") return "done";
  if ((order.opsStatus ?? "PENDING") === "PENDING") return "approve";
  if (["PARCEL_PICKED_UP", "OUT_FOR_DELIVERY"].includes(order.status)) return "delivering";
  if (order.status === "COURIER_ASSIGNED") return order.courierAccept === "ACCEPTED" ? "delivering" : "accept";
  return "assign";
}

async function post(url: string, body: unknown) {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await res.json()) as { ok: boolean; messageAr?: string };
  } catch {
    return { ok: false, messageAr: "تعذر الاتصال بالخادم" };
  }
}

/** Staff work queue: customer and merchant orders apart, one clear next step each (Story 31). */
/** What the courier gets when Operations leave the fee blank: the saved commission share of the order fee. */
export function defaultFeeHint(order: { quote?: { feeAmount: number } | null } | null, pct?: number | null): string {
  const fee = order?.quote?.feeAmount ?? 0;
  if (typeof pct !== "number" || !(fee > 0)) return "إذا تركتها فارغة تُحسب بنسبة عمولة السائق المحفوظة في إعدادات التسعير";
  const share = Math.round(fee * pct) / 100;
  return `إذا تركتها فارغة تُحسب بنسبة عمولة السائق المحفوظة (${pct}%) = ${share} ₪ من ${fee} ₪`;
}

export function OrderBoard({ orders, couriers, canAssign, onOpen, onChanged, onStage, footer, commissionPct, sortingHubs, onOpenSorting }: {
  /** Saved sorting points; a standard order can be sent to one of them straight from its card. */
  sortingHubs?: SortingHubItem[];
  /** Opens the sorting section, where every step after the parcel reaches the sorting point is handled. */
  onOpenSorting?: () => void;
  /** The driver commission saved in the pricing settings, used when no fee is typed. */
  commissionPct?: number | null;
  orders: BoardOrder[];
  couriers: BoardCourier[];
  canAssign: boolean;
  onOpen: (orderId: string) => void;
  onChanged: () => unknown;
  /** Records a delivery stage by hand; only where that is offered. */
  onStage?: (orderId: string) => void;
  footer?: ReactNode;
}) {
  const [type, setType] = useState<"B2C" | "B2B">("B2C");
  const [picked, setPicked] = useState<Stage | null>(null);
  const [search, setSearch] = useState("");
  const [assigning, setAssigning] = useState<BoardOrder | null>(null);
  const [courierId, setCourierId] = useState("");
  const [fee, setFee] = useState("");
  // Empty means a direct delivery without a sorting point.
  const [hubName, setHubName] = useState("");
  const [rejecting, setRejecting] = useState<BoardOrder | null>(null);
  const [cancelling, setCancelling] = useState<BoardOrder | null>(null);
  const [pricing, setPricing] = useState<BoardOrder | null>(null);
  const [price, setPrice] = useState("");
  const [deduction, setDeduction] = useState("0");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const { showDialog, showToast } = useNotify();

  const ofType = orders.filter((o) => (o.orderType === "B2B") === (type === "B2B"));
  const count = (stage: Stage) => ofType.filter((o) => stageOf(o) === stage).length;
  // Until a stage is chosen, open the first one that has work.
  const stage = picked ?? STAGES.find((s) => count(s.id) > 0)?.id ?? "approve";
  const term = search.trim().toLowerCase();
  const shown = term
    ? ofType.filter((o) =>
        [o.trackingNumber, o.merchantName, o.senderName, o.recipient?.name, o.recipient?.phone]
          .some((v) => (v ?? "").toLowerCase().includes(term)),
      )
    : ofType.filter((o) => stageOf(o) === stage);
  const waiting = (b2b: boolean) =>
    orders.filter((o) => (o.orderType === "B2B") === b2b && ["approve", "assign"].includes(stageOf(o))).length;

  async function send(url: string, body: unknown, done: string) {
    setBusy(true);
    const data = await post(url, body);
    setBusy(false);
    if (data.ok) showToast(done, "success");
    else showDialog({ kind: "error", title: "تعذر تنفيذ الإجراء", message: data.messageAr ?? "حاول مرة أخرى" });
    await onChanged();
    return data.ok;
  }

  const decisionUrl = (id: string) => `/api/admin/orders/${encodeURIComponent(id)}/ops-decision`;

  async function approve(order: BoardOrder) {
    await send(decisionUrl(order.orderId), { decision: "APPROVED" }, "تمت الموافقة على الطلب");
  }

  async function reject() {
    if (!rejecting) return;
    const body = { decision: "REJECTED", note: reason.trim() || undefined };
    if (await send(decisionUrl(rejecting.orderId), body, "تم رفض الطلب")) setRejecting(null);
  }

  async function assign() {
    if (!assigning || !courierId) return;
    const order = assigning;
    setAssigning(null);
    const amount = fee.trim() === "" ? undefined : Number(fee);
    if (viaSorting) {
      // Pickup to the sorting point: the courier's fee is mandatory, typed or the saved commission share.
      await send(
        "/api/admin/sorting",
        {
          orderIds: [order.orderId],
          stage: "PICKUP_FOR_SORTING",
          courierId,
          hubName,
          ...(amount !== undefined && Number.isFinite(amount) && amount > 0 ? { driverFee: amount } : { useCommission: true }),
        },
        `تم تحويل الطلب لنقطة الفرز ${hubName} وإسناده للمندوب`,
      );
      return;
    }
    await send(
      "/api/admin/dispatch",
      { orderId: order.orderId, courierId, ...(Number.isFinite(amount) ? { driverFee: amount } : {}) },
      "تم تعيين المندوب وإشعاره",
    );
  }

  async function broadcast() {
    if (!assigning) return;
    const order = assigning;
    setAssigning(null);
    const amount = fee.trim() === "" ? undefined : Number(fee);
    await send(
      "/api/admin/dispatch/broadcast",
      { orderId: order.orderId, ...(Number.isFinite(amount) ? { driverFee: amount } : {}) },
      "تم إرسال إشعار الطلب لجميع الكباتن المتاحين (أول من يوافق يأخذه)",
    );
  }

  function openAssign(order: BoardOrder) {
    setAssigning(order);
    setCourierId("");
    setFee("");
    setHubName(canSort(order) ? (sortingHubs?.[0]?.name ?? "") : "");
  }

  /** A standard order that has not entered sorting yet can be picked up for a sorting point. */
  const canSort = (o: BoardOrder | null) =>
    Boolean(o) && o!.serviceType !== "EXPRESS" && !o!.sortingStage && o!.status !== "COURIER_ASSIGNED" && (sortingHubs?.length ?? 0) > 0;
  const viaSorting = canSort(assigning) && hubName !== "";
  const hasPct = typeof commissionPct === "number";
  const feeTyped = fee.trim() !== "" && Number(fee) > 0;
  const feeMissing = viaSorting && !feeTyped && !hasPct;

  async function decideCancel(order: BoardOrder, decision: "APPROVED" | "REJECTED") {
    await send(
      `/api/admin/orders/${encodeURIComponent(order.orderId)}/cancel-decision`,
      { decision },
      decision === "APPROVED" ? "تم إلغاء الطلب" : "تم رفض طلب الإلغاء",
    );
  }

  /** A store order arrives without a price: Operations set what the store will be charged. */
  async function confirmPrice() {
    if (!pricing) return;
    const amount = Number(price);
    if (!Number.isFinite(amount) || amount <= 0) return;
    const order = pricing;
    if (await send(`/api/admin/orders/${encodeURIComponent(order.orderId)}/delivery-fee`, { feeAmount: amount }, "تم تحديد سعر التوصيل على المتجر")) {
      setPricing(null);
    }
  }

  /** The customer phoned support after the courier was on the way: staff cancel and set the deduction. */
  async function confirmStaffCancel() {
    if (!cancelling) return;
    const amount = Number(deduction || 0);
    if (!Number.isFinite(amount) || amount < 0) return;
    const order = cancelling;
    if (await send(`/api/admin/orders/${encodeURIComponent(order.orderId)}/staff-cancel`, { deduction: amount }, "تم إلغاء الطلب وإشعار المندوب والزبون")) {
      setCancelling(null);
    }
  }

  async function decideCourierReject(order: BoardOrder, decision: "APPROVED" | "REJECTED") {
    const ok = await send(
      `/api/admin/orders/${encodeURIComponent(order.orderId)}/courier-reject-decision`,
      { decision },
      decision === "APPROVED"
        ? order.sortingStage
          ? "تمت الموافقة على رفض المندوب — رجع الطلب لقسم الفرز لتحديد مندوب جديد"
          : "تمت الموافقة على رفض المندوب — يمكنك الآن إسناد الطلب لمندوب جديد أو إرساله للجميع"
        : "تم رفض اعتذار المندوب وإبقاء الطلب مسنداً إليه",
    );
    // A sorted order is assigned again from the sorting section, never from here.
    if (ok && decision === "APPROVED" && !order.sortingStage) {
      openAssign(order);
    }
  }

  const free = (c: BoardCourier) => c.isAvailable !== false && !c.activeTaskCount;
  const choices = couriers
    .filter((c) => c.isActive !== false)
    .sort((a, b) => Number(free(b)) - Number(free(a)) || (a.activeTaskCount ?? 0) - (b.activeTaskCount ?? 0));

  function actions(order: BoardOrder) {
    const current = stageOf(order);
    const unpaid = order.payment?.status === "PENDING_REVIEW";
    // A store order has no fee until Operations set one.
    const unpriced = order.orderType === "B2B" && (order.quote?.feeAmount ?? 0) <= 0;
    return (
      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
        {canAssign && current === "approve" && unpriced && (
          <Button variant="contained" color="warning" disabled={busy} onClick={() => { setPricing(order); setPrice(""); }}>
            تحديد سعر التوصيل على المتجر
          </Button>
        )}
        {canAssign && current === "approve" && !unpriced && (
          <>
            {unpaid ? (
              <Button variant="contained" color="warning" onClick={() => onOpen(order.orderId)}>
                راجع إشعار الدفع أولاً
              </Button>
            ) : (
              <Button variant="contained" disabled={busy} onClick={() => void approve(order)}>
                موافقة على الطلب
              </Button>
            )}
            <Button color="error" onClick={() => { setRejecting(order); setReason(""); }}>
              رفض
            </Button>
          </>
        )}
        {canAssign && current === "assign" && !order.sortingStage && (
          <Button variant="contained" disabled={busy} onClick={() => openAssign(order)}>
            تعيين مندوب
          </Button>
        )}
        {current === "assign" && order.sortingStage && (
          <>
            <Chip size="small" color="info" label={`في نقطة الفرز${order.sortingHub ? `: ${order.sortingHub}` : ""}`} sx={{ fontWeight: 700 }} />
            {canAssign && onOpenSorting && (
              <Button variant="contained" onClick={onOpenSorting}>
                إسناد مندوب التوصيل من الفرز
              </Button>
            )}
          </>
        )}
        {canAssign && order.cancelRequest === "PENDING" && (
          <>
            <Button variant="contained" color="error" disabled={busy} onClick={() => void decideCancel(order, "APPROVED")}>
              موافقة على الإلغاء
            </Button>
            <Button variant="outlined" color="inherit" disabled={busy} onClick={() => void decideCancel(order, "REJECTED")}>
              رفض الإلغاء
            </Button>
          </>
        )}
        {canAssign && order.courierAccept === "REJECT_PENDING" && (
          <>
            <Button
              variant="contained"
              color="warning"
              disabled={busy}
              onClick={() => void decideCourierReject(order, "APPROVED")}
            >
              موافقة على الرفض وإعادة الإسناد
            </Button>
            <Button
              variant="outlined"
              color="inherit"
              disabled={busy}
              onClick={() => void decideCourierReject(order, "REJECTED")}
            >
              رفض الاعتذار
            </Button>
          </>
        )}
        {canAssign && order.status === "COURIER_ASSIGNED" && order.courierAccept !== "REJECT_PENDING" && (
          <Button color="error" disabled={busy} onClick={() => { setCancelling(order); setDeduction("0"); }}>
            إلغاء الطلب (بطلب الزبون)
          </Button>
        )}
        {canAssign && current === "accept" && order.courierAccept !== "REJECT_PENDING" && (
          <Button variant="outlined" disabled={busy} onClick={() => openAssign(order)}>
            تغيير المندوب
          </Button>
        )}
        {canAssign && onStage && ["accept", "delivering"].includes(current) && (
          <Button variant="outlined" onClick={() => onStage(order.orderId)}>
            تحديث المرحلة
          </Button>
        )}
        <Button onClick={() => onOpen(order.orderId)}>التفاصيل</Button>
      </Stack>
    );
  }

  return (
    <Card sx={{ borderRadius: 2 }}>
      <CardContent sx={{ p: { xs: 1.5, md: 2.5 } }}>
        <Tabs
          value={type}
          onChange={(_, value: "B2C" | "B2B") => { setType(value); setPicked(null); }}
          variant="fullWidth"
          sx={{ mb: 2, borderBottom: "1px solid #E2E8F0" }}
        >
          <Tab value="B2C" sx={{ fontWeight: 800 }} label={`طلبات الزبائن${waiting(false) ? ` (${waiting(false)} تنتظرك)` : ""}`} />
          <Tab value="B2B" sx={{ fontWeight: 800 }} label={`طلبات المتاجر${waiting(true) ? ` (${waiting(true)} تنتظرك)` : ""}`} />
        </Tabs>

        <Stack
          direction="row"
          spacing={1}
          sx={{ mb: 1.5, overflowX: "auto", pb: 0.5, flexWrap: { xs: "nowrap", md: "wrap" }, rowGap: 1, "& > *": { flexShrink: 0 } }}
        >
          {STAGES.map((s) => {
            const n = count(s.id);
            const active = !term && stage === s.id;
            const needsAction = n > 0 && ["approve", "assign", "accept"].includes(s.id);
            return (
              <Chip
                key={s.id}
                label={`${s.label} · ${n}`}
                color={active ? "primary" : needsAction ? "warning" : "default"}
                variant={active ? "filled" : "outlined"}
                onClick={() => { setPicked(s.id); setSearch(""); }}
                sx={{ fontWeight: needsAction || active ? 800 : 600, opacity: n === 0 && !active ? 0.55 : 1, height: 36, px: 0.5 }}
              />
            );
          })}
        </Stack>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mb: 2 }}>
          <TextField
            size="small"
            fullWidth
            placeholder="بحث برقم التتبع أو اسم المتجر أو المستلم..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            slotProps={{
              input: {
                endAdornment: search ? (
                  <Button size="small" onClick={() => setSearch("")} sx={{ minWidth: 0, px: 1 }}>مسح</Button>
                ) : undefined,
              },
            }}
          />
          <Button variant="contained" sx={{ whiteSpace: "nowrap", flexShrink: 0, px: 2.5 }} onClick={() => setManualOpen(true)}>
            + طلب لزبون خارج المنصة
          </Button>
        </Stack>

        <ManualOrderDialog open={manualOpen} onClose={() => setManualOpen(false)} onCreated={async () => { await onChanged(); }} />

        <Stack spacing={1.5}>
          {shown.length === 0 && (
            <Typography color="text.secondary" align="center" sx={{ py: 4 }}>
              {term ? "لا يوجد طلب بهذا الرقم." : "لا توجد طلبات في هذه المرحلة."}
            </Typography>
          )}
          {shown.map((order) => {
            const current = stageOf(order);
            const cancelAsked = order.cancelRequest === "PENDING";
            return (
              <Box
                key={order.orderId}
                sx={{
                  border: "1px solid",
                  borderColor: cancelAsked ? "#FCA5A5" : current === "done" ? "#6EE7B7" : "#E2E8F0",
                  bgcolor: cancelAsked ? "#FEF2F2" : current === "done" ? "#ECFDF5" : undefined,
                  borderInlineStart: cancelAsked ? "5px solid #DC2626" : current === "done" ? "5px solid #10B981" : undefined,
                  borderRadius: 2,
                  p: 2,
                }}
              >
                <Stack direction={{ xs: "column", md: "row" }} spacing={2} justifyContent="space-between">
                  <Box sx={{ minWidth: 220 }}>
                    <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
                      <Typography fontWeight={800}>{order.trackingNumber}</Typography>
                      {order.quote && (order.orderType === "B2B" && order.quote.feeAmount <= 0
                        ? <Chip size="small" color="warning" label="بانتظار تحديد السعر" />
                        : <Chip size="small" label={`${order.quote.feeAmount} ₪`} />)}
                      <PaymentReceiptBadge payment={order.payment} onInspect={() => onOpen(order.orderId)} />
                    </Stack>
                    <Typography variant="body2" fontWeight={700} sx={{ mt: 0.75 }}>
                      {type === "B2B" ? `متجر: ${order.merchantName ?? "—"}` : `المرسل: ${order.senderName ?? "—"}`}
                      {order.recipient?.name ? ` ← إلى: ${order.recipient.name}` : ""}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      <strong>من:</strong> {place(order.senderAddress)}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      <strong>إلى:</strong> {place(order.recipient?.address)}
                    </Typography>
                    {order.parcelBrief && (
                      <Typography variant="body2" color="text.secondary">
                        <strong>الطرد:</strong> {order.parcelBrief}
                      </Typography>
                    )}
                    {order.assignedCourierName && (
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.5 }}>
                        <Avatar src={order.assignedCourierAvatar || undefined} alt={order.assignedCourierName} sx={{ width: 32, height: 32 }}>
                          {order.assignedCourierName.slice(0, 1)}
                        </Avatar>
                        <Typography variant="body2" color="primary">
                          المندوب: {order.assignedCourierName}
                          {order.assignedCourierVehicle ? ` · ${order.assignedCourierVehicle}` : ""}
                        </Typography>
                      </Stack>
                    )}
                    {typeof order.pickupLegFee === "number" && (
                      <Chip size="small" variant="outlined" color="info" label={`أجرة الاستلام للفرز: ${order.pickupLegFee} ₪`} sx={{ mt: 0.75, fontWeight: 700 }} />
                    )}
                    {cancelAsked && (
                      <Chip size="small" color="error" label={order.orderType === "B2B" ? "طلب إلغاء من المتجر — بانتظار القرار" : "طلب إلغاء من الزبون — بانتظار القرار"} sx={{ mt: 0.75, fontWeight: 800 }} />
                    )}
                    {order.courierAccept === "REJECT_PENDING" && (
                      <Chip
                        size="small"
                        color="warning"
                        label={`طلب رفض من المندوب: ${order.failureReason || "—"}`}
                        sx={{ mt: 0.75, fontWeight: 700 }}
                      />
                    )}
                    {order.payment?.batch && (
                      <Typography variant="caption" color="text.secondary">
                        ضمن دفعة واحدة لـ{order.payment.batch.size} طرود ({order.payment.batch.total} ₪)
                      </Typography>
                    )}
                  </Box>
                  <Box sx={{ flex: 1, maxWidth: { md: 520 } }}>
                    {current === "closed" ? (
                      <Chip color="error" label={isReturnedParcel(order) ? `${RETURNED_CANCELLED_AR} — ${order.failureReason}` : order.failureReason || "مرفوض / ملغي"} />
                    ) : (
                      <Stepper activeStep={STEP_OF[current]} alternativeLabel
                        sx={{ "& .MuiStepLabel-label": { fontSize: "0.7rem", fontWeight: 700, mt: 0.5 } }}>
                        {STEPS.map((label) => (
                          <Step key={label}><StepLabel>{label}</StepLabel></Step>
                        ))}
                      </Stepper>
                    )}
                    {current === "done" && <OrderRatingSummary rating={order.rating} />}
                  </Box>
                </Stack>
                <Box sx={{ mt: 1.5 }}>{actions(order)}</Box>
              </Box>
            );
          })}
        </Stack>
        {footer}
      </CardContent>

      <Dialog open={Boolean(assigning)} onClose={() => setAssigning(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>اختر المندوب — {assigning?.trackingNumber}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            {place(assigning?.senderAddress)} ← {place(assigning?.recipient?.address)}
          </Typography>
          {canSort(assigning) && (
            <FormControl fullWidth size="small" sx={{ mb: 1.25 }}>
              <InputLabel>نقطة الفرز</InputLabel>
              <Select label="نقطة الفرز" value={hubName} onChange={(e) => setHubName(e.target.value)}>
                {sortingHubs!.map((h) => (
                  <MenuItem key={h.name} value={h.name}>{h.name}{h.address ? ` — ${h.address}` : ""}</MenuItem>
                ))}
                <MenuItem value="">بدون فرز — توصيل مباشر للمستلم</MenuItem>
              </Select>
            </FormControl>
          )}
          {viaSorting && (
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>
              يستلم المندوب الطرد من المرسل ويوصله لنقطة الفرز فقط، ولا يرى بيانات المستلم.
            </Typography>
          )}
          <List dense>
            {choices.map((c) => {
              const holds = assigning?.courierId === c.courierId;
              return (
                <ListItemButton key={c.courierId} disabled={holds} selected={courierId === c.courierId}
                  onClick={() => setCourierId(c.courierId)}
                  sx={{ border: "1px solid #E2E8F0", borderRadius: 2, mb: 0.75 }}>
                  <ListItemText
                    primary={<Typography fontWeight={700}>{c.name}</Typography>}
                    secondary={`${c.zone} · معه ${c.activeTaskCount ?? 0} طرد`}
                  />
                  <Chip size="small" label={holds ? "المندوب الحالي" : free(c) ? "متاح" : "مشغول"}
                    color={holds ? "default" : free(c) ? "success" : "warning"} />
                </ListItemButton>
              );
            })}
          </List>
          {choices.length === 0 && <Typography color="text.secondary">لا يوجد مناديب مفعّلون.</Typography>}
          <TextField fullWidth size="small" type="number" label={viaSorting ? "أجرة الاستلام للفرز (₪)" : "أجرة المندوب (₪) — اختيارية"} value={fee}
            required={feeMissing} error={feeMissing}
            onChange={(e) => setFee(e.target.value)}
            helperText={feeMissing ? "نسبة العمولة غير محددة في الإعدادات، اكتب الأجرة" : defaultFeeHint(assigning, commissionPct)} sx={{ mt: 1 }} />
          {!viaSorting && <Button
            fullWidth
            variant="outlined"
            color="primary"
            disabled={busy}
            onClick={() => void broadcast()}
            sx={{ mt: 1.5, fontWeight: 700 }}
          >
            إرسال لجميع الكباتن (أول من يوافق يأخذه)
          </Button>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAssigning(null)}>إلغاء</Button>
          <Button variant="contained" disabled={!courierId || busy || feeMissing} onClick={() => void assign()}>
            {viaSorting ? "تحويل لنقطة الفرز وإسناد" : "تعيين للمندوب"}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(pricing)} onClose={() => setPricing(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>سعر التوصيل — {pricing?.trackingNumber}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            {pricing?.merchantName ? `يُحاسَب المتجر (${pricing.merchantName}) على هذا السعر لاحقًا. ` : "يُحاسَب المتجر على هذا السعر لاحقًا. "}
            لا يُحصَّل أي مبلغ من الزبون عبر المنصة.
          </Typography>
          <TextField fullWidth type="number" label="سعر التوصيل (₪)" value={price}
            onChange={(e) => setPrice(e.target.value)} inputProps={{ min: 0, step: "0.5" }} autoFocus />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPricing(null)}>تراجع</Button>
          <Button variant="contained" disabled={busy || !(Number(price) > 0)} onClick={() => void confirmPrice()}>
            حفظ السعر
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(cancelling)} onClose={() => setCancelling(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>إلغاء الطلب بطلب الزبون — {cancelling?.trackingNumber}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            سيُشعَر المندوب على لوحته والزبون. حدّد مبلغ الخصم من رسوم التوصيل (إن كان المندوب قد تحرك)، ويُرجع الباقي للزبون.
          </Typography>
          <TextField fullWidth type="number" label="المبلغ المخصوم من رسوم التوصيل (₪)" value={deduction}
            onChange={(e) => setDeduction(e.target.value)} inputProps={{ min: 0, step: "0.5" }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCancelling(null)}>تراجع</Button>
          <Button variant="contained" color="error" disabled={busy} onClick={() => void confirmStaffCancel()}>
            تأكيد الإلغاء
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(rejecting)} onClose={() => setRejecting(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>رفض الطلب — {rejecting?.trackingNumber}</DialogTitle>
        <DialogContent>
          <TextField fullWidth multiline rows={2} label="سبب الرفض (يظهر للزبون)" value={reason}
            onChange={(e) => setReason(e.target.value)} sx={{ mt: 1 }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRejecting(null)}>إلغاء</Button>
          <Button variant="contained" color="error" disabled={busy} onClick={() => void reject()}>
            تأكيد الرفض
          </Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}
