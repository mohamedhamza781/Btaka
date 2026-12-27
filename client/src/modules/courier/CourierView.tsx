import { logoutFromPortal } from "../../utils/logout.ts";
import { useEffect, useRef, useState } from "react";
import { compressAvatar } from "../../utils/imageAvatar.ts";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  IconButton,
  Paper,
  Rating,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import {
  AccountBalanceWalletOutlined as WalletIcon,
  Close as CloseIcon,
  NotificationsActive as BellIcon,
  TwoWheeler as MotorIcon,
  ArrowBack as ArrowBackIcon,
  BuildOutlined as MaintIcon,
  CallOutlined as CallIcon,
  CheckCircleOutline as CheckIcon,
  DirectionsCarOutlined as CarIcon,
  ErrorOutline as FailIcon,
  HistoryOutlined as HistoryIcon,
  HomeOutlined as HomeIcon,
  Inventory2Outlined as ParcelIcon,
  LocationOnOutlined as LocationIcon,
  Logout as LogoutIcon,
  NotificationsActiveOutlined as SoundIcon,
  PersonOutline as ProfileIcon,
  SupportAgentOutlined as SupportIcon,
} from "@mui/icons-material";
import { KpiGrid, KpiStatCard } from "../../components/KpiStatCard.tsx";
import type { StaffAuthPayload } from "../auth/LoginView.tsx";
import { useRealtimeNotifications } from "../../hooks/useRealtimeNotifications.ts";
import { useNotify } from "../../components/NotificationProvider.tsx";
import { InstallAppPrompt } from "../../components/InstallAppPrompt.tsx";
import { useLiveRefresh } from "../../hooks/useLiveRefresh.ts";
import { useOnline } from "../../hooks/useOnline.ts";
import { triggerOrderAlert } from "../../utils/alertFeedback.ts";

type DriverTab = "home" | "available" | "wallet" | "history" | "profile";
// The courier only picks these two; "busy" is derived from an accepted delivery in progress.
type AvailabilityMode = "AVAILABLE" | "OFFLINE";

interface AddressInfo {
  governorate?: string;
  city?: string;
  area?: string;
  neighborhood?: string;
  details?: string;
}

interface DriverOrder {
  orderId: string;
  trackingNumber: string;
  status: string;
  courierAccept?: "NONE" | "PENDING" | "ACCEPTED" | "REJECTED" | "REJECT_PENDING";
  parcelBrief: string;
  serviceType: string;
  /** Set when a store's non-urgent parcel goes to the sorting centre instead of a customer. */
  sortingStage?: string | null;
  sortingHub?: string | null;
  sortingAddress?: string | null;
  sortingPhone?: string | null;
  sortingContactName?: string | null;
  /** Orders handed over together share it; the courier answers them as one request. */
  batchId?: string | null;
  driverFee: number;
  feePayer: string;
  codAmount: number;
  failureReason?: string | null;
  createdAt: string;
  sender: { name: string; phone: string; address: AddressInfo };
  recipient: { name: string; phone: string; address: AddressInfo };
}

interface OfferInfo {
  tracking: string; from: string; to: string; kind: string; contents: string;
  notes: string; service: string; fee: string; cod: number; fragile: boolean;
}

/** Reads the offer text built by the server; the parcel brief carries "[kind] contents (fragile) — notes". */
function parseOffer(offer: { title: string; body: string }, detail?: DriverOrder): OfferInfo {
  const tracking = /\(([^)]+)\)/.exec(offer.title)?.[1] ?? detail?.trackingNumber ?? "";
  const parts = offer.body.split(" | ");
  const [from = "", to = ""] = (parts[0] ?? "").split(" ← ");
  const brief = detail?.parcelBrief ?? parts[1] ?? "";
  const m = /^\[([^\]]*)\]\s*(.*)$/.exec(brief);
  const rest = (m ? m[2] : brief) ?? "";
  const [contentsRaw, ...noteParts] = rest.split(" — ");
  const fragile = contentsRaw.includes("قابل للكسر");
  const service = detail
    ? detail.serviceType === "EXPRESS" ? "توصيل سريع فوري" : "توصيل قياسي"
    : (parts[2] ?? "توصيل قياسي");
  const fee = detail ? String(detail.driverFee) : (/أجرتك:\s*([\d.]+)/.exec(offer.body)?.[1] ?? "");
  return {
    tracking, from: from.trim(), to: to.trim(),
    kind: m?.[1] ?? "طلب عادي", contents: contentsRaw.trim() || "طرد عادي",
    notes: noteParts.join(" — ").trim(), service, fee, cod: detail?.codAmount ?? 0, fragile,
  };
}

interface DriverProfile {
  courierId: string;
  name: string;
  phone: string;
  zone: string;
  vehicleType: string;
  maxWeightKg: number;
  isAvailable: boolean;
  isActive: boolean;
  vehicleName?: string;
  shiftStart?: string;
  shiftEnd?: string;
  avatarUrl?: string | null;
  completedCount: number;
  ratingAverage?: number | null;
  ratingCount?: number;
  bankName?: string;
  bankAccountNumber?: string;
  walletNumber?: string;
  lastPayoutRequestAt?: string | null;
  nextPayoutAllowedAt?: string | null;
}

interface WalletPayoutRow {
  id: string;
  amount: number;
  note: string;
  receiptUrl?: string | null;
  recordedBy: string;
  createdAt: string;
}

interface DriverDashboardData {
  courier: DriverProfile;
  activeOrders: DriverOrder[];
  availableOrders: DriverOrder[];
  historyOrders: DriverOrder[];
  redirectedOrders: Array<{ orderId: string; trackingNumber: string; route: string; at: string }>;
  supportPhone?: string;
  wallet: {
    earningsBalance: number;
    /** Earned on parcels carried from stores to sorting points; already part of the balance. */
    sortingLegTotal?: number;
    deductedTotal?: number;
    paidTotal?: number;
    payouts?: WalletPayoutRow[];
    deductions?: WalletDeduction[];
    /** Fees set for returned parcels this courier carried back; already in the balance. */
    returnFees?: Array<{ orderId: string; trackingNumber: string; amount: number; at: string | null }>;
    codCustody: number;
    todayEarnings: number;
    todayDeliveredCount: number;
  };
}

/** Money taken for a damaged or lost parcel (Story 35). */
interface WalletDeduction {
  id: string;
  trackingNumber: string;
  parcelBrief: string;
  amount: number;
  reason: "DAMAGED" | "LOST" | "OTHER";
  note: string;
  createdAt: string;
  voidedAt: string | null;
}

const DEDUCTION_REASON_LABEL: Record<WalletDeduction["reason"], string> = {
  DAMAGED: "كسر أو ضرر في الطرد",
  LOST: "فقدان الطرد",
  OTHER: "سبب آخر",
};

interface StageUpdate {
  idempotencyKey: string;
  orderId: string;
  targetStatus: "PARCEL_PICKED_UP" | "OUT_FOR_DELIVERY" | "DELIVERED";
  clientTimestamp: string;
}

const VEHICLE_LABELS: Record<string, string> = {
  BICYCLE: "دراجة توصيل",
  CAR: "سيارة",
  VAN: "فان مغلق",
  PICKUP_TRUCK: "بيك أب",
};

/** The sorting point as Operations set it when assigning: its name and the address to go to. */
function SortingPointCard({ title, order }: { title: string; order: { sortingHub?: string | null; sortingAddress?: string | null; sortingPhone?: string | null; sortingContactName?: string | null } }) {
  return (
    <Card variant="outlined" sx={{ borderRadius: 2, borderColor: "info.main" }}>
      <CardContent sx={{ p: 2 }}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.75 }}>
          <LocationIcon color="info" fontSize="small" />
          <Typography variant="subtitle2" fontWeight={800}>
            {title}
          </Typography>
        </Stack>
        <Typography variant="body2" fontWeight={700}>
          {order.sortingHub ? `نقطة الفرز: ${order.sortingHub}` : "نقطة الفرز"}
        </Typography>
        <Typography variant="caption" color="text.secondary" display="block">
          {order.sortingAddress || "لم تحدد العمليات عنوان النقطة بعد، تواصل مع العمليات."}
        </Typography>
        {order.sortingContactName && (
          <Typography variant="caption" color="text.secondary" display="block">
            المسؤول: {order.sortingContactName}
          </Typography>
        )}
        {order.sortingPhone && (
          <Button size="small" variant="outlined" startIcon={<CallIcon />} href={`tel:${order.sortingPhone}`} sx={{ mt: 1 }}>
            {order.sortingContactName ? `اتصال بـ${order.sortingContactName}` : "اتصال بمسؤول النقطة"}: {order.sortingPhone}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/** The delivery leg of a sorted parcel starts at the sorting centre, not at the sender. */
const SORTED_LEG_LABELS: Record<string, string> = {
  COURIER_ASSIGNED: "تم القبول — بانتظار الاستلام من الفرز",
  PARCEL_PICKED_UP: "تم الاستلام من الفرز",
  OUT_FOR_DELIVERY: "في الطريق للمستلم",
};

/**
 * A store's standard parcel is first carried to a sorting point. That courier never sees the final
 * recipient: the delivery courier meets them later, from the sorting point.
 */
function isPickupLeg(o: { serviceType?: string; sortingStage?: string | null }): boolean {
  return o.serviceType !== "EXPRESS" && (!o.sortingStage || o.sortingStage === "PICKUP_FOR_SORTING");
}

/** The sorting point as one line: its name, address and the person in charge. */
function sortingPointText(o: { sortingHub?: string | null; sortingAddress?: string | null; sortingContactName?: string | null }): string {
  const parts = [o.sortingHub ? `نقطة الفرز (${o.sortingHub})` : "نقطة الفرز", o.sortingAddress, o.sortingContactName ? `المسؤول: ${o.sortingContactName}` : ""];
  return parts.filter(Boolean).join(" — ");
}

/** What the courier sees as the parcel's name: who sends it and who gets it, never an internal tracking code. */
function parcelTitle(o: {
  sender: { name: string };
  recipient: { name: string };
  serviceType?: string;
  sortingStage?: string | null;
}): string {
  const hub = "نقطة الفرز";
  if (o.sortingStage === "SORTED_FOR_DELIVERY") return `${hub} ← ${o.recipient.name || "المستلم"}`;
  if (o.serviceType !== "EXPRESS" && (!o.sortingStage || o.sortingStage === "PICKUP_FOR_SORTING")) {
    return `${o.sender.name || "المرسل"} ← ${hub}`;
  }
  return `${o.sender.name || "المرسل"} ← ${o.recipient.name || "المستلم"}`;
}

/** An address as the sender wrote it: the area, then what follows it (a bank, a street, a landmark). */
const placeText = (address?: { area?: string; details?: string } | null) =>
  [address?.area, address?.details].map((v) => v?.trim()).filter(Boolean).join(" — ");

/** The route line of an active parcel: sorted parcels start at the sorting point, store pickups end there. */
function routeLine(o: { sender: { address?: { area?: string } }; recipient: { address?: { area?: string } }; serviceType?: string; sortingStage?: string | null; sortingHub?: string | null }): string {
  const hub = o.sortingHub ? `نقطة الفرز (${o.sortingHub})` : "نقطة الفرز";
  if (o.sortingStage === "SORTED_FOR_DELIVERY") return `${hub} ← ${o.recipient.address?.area || "التسليم"}`;
  if (o.serviceType !== "EXPRESS" && (!o.sortingStage || o.sortingStage === "PICKUP_FOR_SORTING")) {
    return `${o.sender.address?.area || "الاستلام"} ← ${hub}`;
  }
  return `${o.sender.address?.area || "الاستلام"} ← ${o.recipient.address?.area || "التسليم"}`;
}

function stageLabel(order: { status: string; sortingStage?: string | null }): { label: string; color: "primary" | "warning" | "success" | "error" | "default" } {
  const base = STATUS_LABELS[order.status] ?? { label: order.status, color: "default" as const };
  const sorted = order.sortingStage === "SORTED_FOR_DELIVERY" ? SORTED_LEG_LABELS[order.status] : undefined;
  return sorted ? { ...base, label: sorted } : base;
}

const STATUS_LABELS: Record<string, { label: string; color: "primary" | "warning" | "success" | "error" | "default" }> = {
  CREATED: { label: "جديد", color: "default" },
  AWAITING_COURIER_ASSIGNMENT: { label: "جاهز للقبول", color: "primary" },
  COURIER_ASSIGNED: { label: "تم القبول — بانتظار الاستلام", color: "primary" },
  PARCEL_PICKED_UP: { label: "تم الاستلام من المرسل", color: "warning" },
  OUT_FOR_DELIVERY: { label: "في الطريق للتسليم", color: "warning" },
  DELIVERED: { label: "تم التسليم", color: "success" },
  DELIVERY_FAILED: { label: "مرتجع / تعذر التسليم", color: "error" },
  CANCELLED: { label: "ملغي", color: "error" },
};

const FEE_PAYER_LABELS: Record<string, string> = {
  MERCHANT: "مدفوع من التاجر / المرسل",
  CUSTOMER: "على المستلم عند التسليم",
  SPLIT: "مقسم بين المرسل والمستلم",
};

const FAIL_REASONS = [
  "المستلم لا يرد",
  "العنوان خاطئ أو غير واضح",
  "رفض الاستلام",
  "تأجيل بناءً على طلب المستلم",
];

/** Where earlier versions kept a copy of the dashboard; removed from the device on load. */
const OLD_CACHE_KEY_PREFIX = "batka_driver_cache_";
const NO_CONNECTION = "لا يوجد اتصال بالإنترنت. اتصل بالعمليات ليحدّثوا مرحلة الطرد.";

export function CourierView({ courier: authCourier }: { courier?: StaffAuthPayload | null } = {}) {
  const courierId = authCourier?.userId || "drv_1";

  const [tab, setTab] = useState<DriverTab>("home");
  const [dashboard, setDashboard] = useState<DriverDashboardData | null>(null);
  const [availability, setAvailability] = useState<AvailabilityMode>("AVAILABLE");
  const [activeParcel, setActiveParcel] = useState<DriverOrder | null>(null);

  const [soundEnabled, setSoundEnabled] = useState(true);

  const [walletPeriod, setWalletPeriod] = useState<"TODAY" | "WEEK" | "MONTH">("TODAY");
  const [historyFilter, setHistoryFilter] = useState<"ALL" | "DELIVERED" | "FAILED">("ALL");

  const [failOpen, setFailOpen] = useState(false);
  // The parcel a failed delivery is being recorded for (several can be open together).
  const [failTarget, setFailTarget] = useState<DriverOrder | null>(null);
  const [failReason, setFailReason] = useState(FAIL_REASONS[0]);
  const [rejectTargetOrderId, setRejectTargetOrderId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [offer, setOffer] = useState<{ orderId: string; title: string; body: string } | null>(null);
  // When the offer opened, so a dashboard fetched before that cannot close it by mistake.
  const offerRef = useRef<{ orderId: string; at: number } | null>(null);
  // Assignments the courier postponed; they stay in the approval list on the dashboard.
  const [postponedIds, setPostponedIds] = useState<string[]>([]);
  const [rejectBatchIds, setRejectBatchIds] = useState<string[] | null>(null);
  const [claimedOrderDialog, setClaimedOrderDialog] = useState<{
    orderId: string;
    trackingNumber: string;
    parcelBrief: string;
    serviceType: string;
    driverFee: number;
    sortingStage?: string | null;
    sortingHub?: string | null;
    sortingAddress?: string | null;
    sortingContactName?: string | null;
    sender: { name: string; phone: string; address: AddressInfo };
    recipient: { name: string; phone: string; address: AddressInfo };
  } | null>(null);

  const { showDialog, showToast } = useNotify();
  const [maintText, setMaintText] = useState("");
  const [leaveText, setLeaveText] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [walletNumber, setWalletNumber] = useState("");
  const [savingBank, setSavingBank] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);

  /** Uploads (or with "" removes) the courier's own photo; it is shown to customers and staff. */
  async function savePhoto(image: string) {
    setSavingPhoto(true);
    try {
      const res = await fetch("/api/courier/avatar", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courierId, image }),
      });
      const data = await res.json();
      if (data.ok) {
        showToast(image ? "تم حفظ صورتك وستظهر للزبائن والإدارة" : "تمت إزالة الصورة", "success");
        await loadDashboard();
      } else showToast(data.messageAr ?? "تعذر حفظ الصورة", "error");
    } catch {
      showToast("تعذر رفع الصورة. تأكد من الاتصال بالإنترنت.", "error");
    } finally {
      setSavingPhoto(false);
    }
  }

  async function loadDashboard() {
    const startedAt = Date.now();
    try {
      const res = await fetch(`/api/courier/dashboard?courierId=${encodeURIComponent(courierId)}`);
      const data = await res.json();
      if (data.ok) {
        const next: DriverDashboardData = {
          courier: data.courier,
          activeOrders: data.activeOrders ?? [],
          availableOrders: data.availableOrders ?? [],
          historyOrders: data.historyOrders ?? [],
          redirectedOrders: data.redirectedOrders ?? [],
          wallet: data.wallet,
          supportPhone: data.supportPhone ?? "",
        };
        setDashboard(next);
        // An offer another courier already took is gone from the open list: close it, even if the live event was missed.
        const shown = offerRef.current;
        if (shown && startedAt > shown.at && !next.availableOrders.some((o) => o.orderId === shown.orderId)) {
          setOffer(null);
        }
        setAvailability(data.courier.isAvailable ? "AVAILABLE" : "OFFLINE");
        setBankName(data.courier.bankName ?? "");
        setBankAccountNumber(data.courier.bankAccountNumber ?? "");
        setWalletNumber(data.courier.walletNumber ?? "");
        if (activeParcel) {
          // A finished parcel closes only its own page: another accepted parcel takes its place, if any.
          const updated =
            next.activeOrders.find((o) => o.orderId === activeParcel.orderId) ??
            next.activeOrders.find((o) => o.courierAccept !== "PENDING" && o.courierAccept !== "REJECT_PENDING") ??
            null;
          setActiveParcel(updated);
        }
      }
    } catch {
      showToast("تعذر تحديث البيانات — تحقق من الإنترنت", "warning");
    }
  }

  const online = useOnline(() => void loadDashboard());

  useEffect(() => {
    window.localStorage.removeItem(`${OLD_CACHE_KEY_PREFIX}${courierId}`);
  }, [courierId]);

  useEffect(() => {
    void loadDashboard();
  }, [courierId]);

  useLiveRefresh(() => void loadDashboard());

  const { permission: pushPermission, requestPushPermission } = useRealtimeNotifications(
    "courier",
    courierId,
    (ev) => {
      if (ev.eventType === "PARCEL_ASSIGNED" || ev.eventType === "BROADCAST_ORDER_OFFER" || ev.eventType === "PAYOUT_SETTLED") {
        triggerOrderAlert();
      }
      if (ev.eventType === "ORDER_REDIRECTED") {
        setActiveParcel((cur) => (cur && cur.orderId === ev.orderId ? null : cur));
        showDialog({ kind: "info", title: ev.titleAr, message: ev.bodyAr });
      } else if (ev.eventType === "ORDER_CANCELLED") {
        setActiveParcel(null);
        showDialog({ kind: "warning", title: ev.titleAr, message: ev.bodyAr });
      } else if (ev.eventType === "COURIER_REJECT_APPROVED" || ev.eventType === "PAYOUT_SETTLED") {
        if (ev.eventType === "COURIER_REJECT_APPROVED") setActiveParcel(null);
        showDialog({
          kind: ev.eventType === "PAYOUT_SETTLED" ? "success" : "info",
          title: ev.titleAr,
          message: ev.bodyAr,
        });
      } else if (ev.eventType === "BROADCAST_ORDER_OFFER" && ev.orderId) {
        offerRef.current = { orderId: ev.orderId, at: Date.now() };
        setOffer({ orderId: ev.orderId, title: ev.titleAr, body: ev.bodyAr });
      } else if (ev.eventType !== "ORDER_CLAIMED" && ev.eventType !== "PARCEL_ASSIGNED") {
        showToast(`${ev.titleAr}: ${ev.bodyAr}`, "info");
      }
      // Someone else took the offered order: close the offer.
      if (ev.eventType === "ORDER_CLAIMED") setOffer((cur) => (cur && cur.orderId === ev.orderId ? null : cur));
      void loadDashboard();
    },
  );

  /** Sends a courier action; without a connection it says so and returns null. */
  async function postCourier(path: string, body: object) {
    try {
      const res = await fetch(`/api/courier/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courierId, ...body }),
      });
      return await res.json();
    } catch {
      showDialog({ kind: "warning", title: "لم يتم الحفظ", message: NO_CONNECTION });
      return null;
    }
  }

  async function handleAvailabilityChange(mode: AvailabilityMode) {
    if (!(await postCourier("availability", { isAvailable: mode === "AVAILABLE" }))) return;
    setAvailability(mode);
    showToast(
      mode === "AVAILABLE" ? "الحالة الآن: متاح لاستقبال الطرود" : "الحالة الآن: غير متاح",
      "info",
    );
  }

  async function handleAcceptOrder(orderId: string) {
    const data = await postCourier("accept", { orderId });
    if (!data) return;
    if (!data.ok) {
      showDialog({
        kind: "error",
        title: "تعذر قبول الطلب",
        message: data.messageAr ?? "سبقك مندوب آخر لاستلام هذا الطلب أو لم يعد متاحاً.",
      });
      await loadDashboard();
      return;
    }
    triggerOrderAlert();
    if (data.order) {
      setClaimedOrderDialog(data.order);
    } else {
      showDialog({
        kind: "success",
        title: "تم قبول الطرد بنجاح",
        message: "تمت إضافة الطرد إلى قائمة مهامك النشطة.",
      });
    }
    await loadDashboard();
    setTab("home");
  }

  async function handleHandoverSorting(orderId: string) {
    const data = await postCourier("handover-sorting", { orderId });
    if (!data) return;
    if (data.ok) {
      showDialog({
        kind: "success",
        title: "تم التسليم للفرز",
        message: "سلّمت الطلب لنقطة الفرز. ستوجّه العمليات مندوب التوصيل حسب المنطقة.",
      });
    } else {
      showDialog({ kind: "warning", title: "تعذر التسليم للفرز", message: data.messageAr ?? "تغيرت حالة الطلب." });
    }
    await loadDashboard();
  }

  async function handleLifecycleStep(
    orderId: string,
    targetStatus: StageUpdate["targetStatus"],
  ) {
    const item: StageUpdate = {
      idempotencyKey: `idem_${orderId}_${targetStatus}_${Date.now()}`,
      orderId,
      targetStatus,
      clientTimestamp: new Date().toISOString(),
    };
    const data = await postCourier("sync", { mutations: [item] });
    if (!data?.ok) return;
    if (data.outcomes?.[0]?.status === "CONFLICT") {
      showDialog({
        kind: "warning",
        title: "تغيرت حالة الطرد",
        message: "مرحلة هذا الطرد تحدّثت من قبل، ربما من العمليات. تم تحديث الشاشة.",
      });
    } else if (targetStatus === "DELIVERED") {
      showDialog({
        kind: "success",
        title: "تم التوصيل والتسليم بنجاح",
        message: "تم تأكيد تسليم الطرد وإضافته إلى سجل التوصيلات المكتملة.",
      });
    } else {
      showToast(
        `تم تحديث حالة الطرد: ${
          (activeParcel?.sortingStage === "SORTED_FOR_DELIVERY" ? SORTED_LEG_LABELS[targetStatus] : undefined) ??
          STATUS_LABELS[targetStatus]?.label ??
          targetStatus
        }`,
        "success",
      );
    }
    await loadDashboard();
  }

  async function handleConfirmFail() {
    const target = failTarget ?? activeParcel;
    if (!target) return;
    const tn = parcelTitle(target);
    const data = await postCourier("fail", { orderId: target.orderId, reason: failReason });
    if (data?.ok) {
      setFailOpen(false);
      setFailTarget(null);
      showDialog({
        kind: "warning",
        title: "تم تسجيل تعذر التسليم",
        message: `تم تحويل الطرد إلى مرتجع للمُرسِل (${failReason}).`,
        referenceLabel: "الطرد",
        referenceValue: tn,
      });
      await loadDashboard();
    }
  }

  async function handleRespondAssignment(
    orderId: string,
    decision: "ACCEPTED" | "REJECTED",
    reason?: string,
  ) {
    if (decision === "REJECTED" && !reason?.trim()) {
      setRejectTargetOrderId(orderId);
      setRejectReason("");
      return;
    }
    const data = await postCourier("respond", {
      orderId,
      decision,
      ...(reason ? { reason: reason.trim() } : {}),
    });
    if (data?.ok) {
      showDialog({
        kind: decision === "ACCEPTED" ? "success" : "info",
        title: decision === "ACCEPTED" ? "تم قبول المهمة" : "تم إرسال طلب الرفض للإدارة",
        message: data.messageAr,
      });
      setRejectTargetOrderId(null);
      setRejectReason("");
      await loadDashboard();
    } else if (data && !data.ok) {
      showDialog({
        kind: "error",
        title: "تعذر تنفيذ الطلب",
        message: data.messageAr ?? "حدث خطأ أثناء إرسال الرد.",
      });
    }
  }

  /** Answers every order of a batch with the same decision; one summary dialog instead of one per order. */
  async function respondBatch(batch: DriverOrder[], decision: "ACCEPTED" | "REJECTED", reason?: string) {
    if (decision === "REJECTED" && !reason?.trim()) {
      setRejectBatchIds(batch.map((o) => o.orderId));
      setRejectReason("");
      return;
    }
    let done = 0;
    let failure: string | undefined;
    for (const o of batch) {
      const data = await postCourier("respond", {
        orderId: o.orderId,
        decision,
        ...(reason ? { reason: reason.trim() } : {}),
      });
      if (!data) return;
      if (data.ok) done += 1;
      else failure = data.messageAr ?? "حدث خطأ أثناء إرسال الرد.";
    }
    setRejectBatchIds(null);
    setRejectReason("");
    showDialog({
      kind: failure ? "error" : decision === "ACCEPTED" ? "success" : "info",
      title: decision === "ACCEPTED" ? "تم قبول المهمة" : "تم إرسال طلب الرفض للإدارة",
      message: failure ? `${done} من ${batch.length} تمت. ${failure}` : `تم الرد على ${done} طلب.`,
    });
    await loadDashboard();
  }

  const profile = dashboard?.courier;
  // The oldest unanswered assignment opens as a dialog; the courier answers it or postpones it.
  const unansweredOrders = (dashboard?.activeOrders ?? []).filter(
    (o) => o.courierAccept === "PENDING" && !postponedIds.includes(o.orderId),
  );
  const firstUnanswered = unansweredOrders[0] ?? null;
  // Orders handed over together open as one request.
  const assignmentBatch = firstUnanswered
    ? firstUnanswered.batchId
      ? unansweredOrders.filter((o) => o.batchId === firstUnanswered.batchId)
      : [firstUnanswered]
    : [];
  const assignmentDialogId = firstUnanswered ? (firstUnanswered.batchId ?? firstUnanswered.orderId) : null;
  useEffect(() => {
    if (!assignmentDialogId) return;
    triggerOrderAlert();
    const timer = window.setInterval(triggerOrderAlert, 7000);
    return () => window.clearInterval(timer);
  }, [assignmentDialogId]);
  const activeOrders = dashboard?.activeOrders ?? [];
  // An unanswered assignment is shown only in the approval list, never twice (Story 25).
  const pendingOrders = activeOrders.filter((o) => o.courierAccept === "PENDING");
  // Orders this courier already declined wait for Operations: they stay out of every list and come back only if Operations refuse the decline.
  const declinedCount = activeOrders.filter((o) => o.courierAccept === "REJECT_PENDING").length;
  // Every order the courier accepted: each has its own page to confirm pickup and delivery.
  const acceptedOrders = activeOrders.filter((o) => o.courierAccept !== "PENDING" && o.courierAccept !== "REJECT_PENDING");
  const primaryActive = acceptedOrders[0] ?? null;
  const availableOrders = dashboard?.availableOrders ?? [];
  const historyOrders = dashboard?.historyOrders ?? [];
  const wallet = dashboard?.wallet ?? {
    earningsBalance: 0,
    deductedTotal: 0,
    deductions: [] as WalletDeduction[],
    codCustody: 0,
    todayEarnings: 0,
    todayDeliveredCount: 0,
  };

  const filteredHistory = historyOrders.filter((o) => {
    if (historyFilter === "DELIVERED") return o.status === "DELIVERED";
    if (historyFilter === "FAILED") return o.status === "DELIVERY_FAILED" || o.status === "CANCELLED";
    return true;
  });

  const periodOrders = historyOrders.filter((o) => {
    if (o.status !== "DELIVERED") return false;
    const dt = new Date(o.createdAt).getTime();
    const now = Date.now();
    if (walletPeriod === "TODAY") return now - dt <= 86_400_000;
    if (walletPeriod === "WEEK") return now - dt <= 7 * 86_400_000;
    return now - dt <= 30 * 86_400_000;
  });
  const periodEarnings = periodOrders.reduce((s, o) => s + o.driverFee, 0);
  const periodAvg = periodOrders.length > 0 ? Math.round((periodEarnings / periodOrders.length) * 10) / 10 : 0;

  /** One parcel's details and its own pickup / delivery buttons. */
  function renderParcel(p: DriverOrder) {
    // A non-urgent parcel is collected and handed to the sorting centre; the delivery leg starts after sorting.
    const fromSorting = p.sortingStage === "SORTED_FOR_DELIVERY";
    const toSorting =
      p.serviceType !== "EXPRESS" && (!p.sortingStage || p.sortingStage === "PICKUP_FOR_SORTING");
    return (
      <Stack spacing={2} key={p.orderId}>
            {/* Parcel Info */}
            <Card variant="outlined" sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 2 }}>
                <Typography variant="subtitle2" fontWeight={800} gutterBottom>
                  معلومات الطرد
                </Typography>
                <Typography variant="body2" fontWeight={700}>
                  {p.parcelBrief}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  نوع الخدمة: {p.serviceType === "EXPRESS" ? "توصيل سريع" : "توصيل قياسي"}
                </Typography>
              </CardContent>
            </Card>

            {/* Pickup Point: the store, or the sorting point on the delivery leg of a sorted parcel */}
            {fromSorting ? (
              <SortingPointCard title="نقطة الاستلام (نقطة الفرز)" order={p} />
            ) : (
            <Card variant="outlined" sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 2 }}>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.75 }}>
                  <LocationIcon color="primary" fontSize="small" />
                  <Typography variant="subtitle2" fontWeight={800}>
                    {toSorting ? "نقطة الاستلام (المتجر)" : "نقطة الاستلام (المُرسِل)"}
                  </Typography>
                </Stack>
                <Typography variant="body2" fontWeight={700}>
                  {p.sender.name} — {p.sender.phone}
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.25 }}>
                  {p.sender.address?.area} · {p.sender.address?.details}
                </Typography>
                <Stack direction="row" spacing={1}>
                  <Button
                    fullWidth
                    size="small"
                    variant="outlined"
                    startIcon={<CallIcon />}
                    href={`tel:${p.sender.phone}`}
                  >
                    اتصال
                  </Button>
                </Stack>
              </CardContent>
            </Card>
            )}

            {/* Delivery Point: the sorting point while the courier is bringing the parcel to sorting */}
            {toSorting ? (
              <SortingPointCard title="نقطة التسليم (نقطة الفرز)" order={p} />
            ) : (
            <Card variant="outlined" sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 2 }}>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.75 }}>
                  <LocationIcon color="warning" fontSize="small" />
                  <Typography variant="subtitle2" fontWeight={800}>
                    نقطة التسليم (المستلِم)
                  </Typography>
                </Stack>
                <Typography variant="body2" fontWeight={700}>
                  {p.recipient.name} — {p.recipient.phone}
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.25 }}>
                  {p.recipient.address?.area} · {p.recipient.address?.details}
                </Typography>
                <Stack direction="row" spacing={1}>
                  <Button
                    fullWidth
                    size="small"
                    variant="outlined"
                    startIcon={<CallIcon />}
                    href={`tel:${p.recipient.phone}`}
                  >
                    اتصال
                  </Button>
                </Stack>
              </CardContent>
            </Card>
            )}

            {/* Financial & COD */}
            <Card variant="outlined" sx={{ borderRadius: 2, bgcolor: "#F8FAFC" }}>
              <CardContent sx={{ p: 2 }}>
                <Typography variant="subtitle2" fontWeight={800} gutterBottom>
                  التفاصيل المالية والتحصيل (COD)
                </Typography>
                <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.5 }}>
                  <Typography variant="body2">أجرتك المحددة للتوصيل</Typography>
                  <Typography fontWeight={800} color="primary">{p.driverFee} ₪</Typography>
                </Stack>
                <Typography variant="caption" color="text.secondary" display="block">
                  جهة الدفع: {FEE_PAYER_LABELS[p.feePayer] ?? p.feePayer}
                </Typography>
                <Divider sx={{ my: 1 }} />
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Typography fontWeight={800}>المطلوب تحصيله نقداً (COD)</Typography>
                  <Typography variant="h6" fontWeight={800} color={p.codAmount > 0 ? "warning.main" : "success.main"}>
                    {p.codAmount} ₪
                  </Typography>
                </Stack>
              </CardContent>
            </Card>

            {/* Sequential Lifecycle Buttons */}
            <Stack spacing={1.25}>
              {p.courierAccept === "PENDING" ? (
                <>
                  <Alert severity="info" sx={{ borderRadius: 2 }}>
                    تم إسناد هذا الطرد إليك من العمليات — يرجى القبول لبدء مراحل التوصيل أو الاعتذار ليتم إسناده لسائق آخر.
                  </Alert>
                  <Button
                    fullWidth
                    size="large"
                    variant="contained"
                    color="primary"
                    onClick={() => void handleRespondAssignment(p.orderId, "ACCEPTED")}
                    sx={{ py: 1.5, borderRadius: 2, fontWeight: 800 }}
                  >
                    قبول الطلب وبدء التوصيل
                  </Button>
                  <Button
                    fullWidth
                    size="large"
                    variant="outlined"
                    color="error"
                    onClick={() => void handleRespondAssignment(p.orderId, "REJECTED")}
                    sx={{ py: 1.25, borderRadius: 2, fontWeight: 700 }}
                  >
                    رفض / اعتذار عن الطلب
                  </Button>
                </>
              ) : (
                <>
                  {toSorting && (
                    <Alert severity="info" sx={{ borderRadius: 2 }}>
                      طلب غير مستعجل: استلمه وسلّمه لنقطة الفرز{p.sortingHub ? ` (${p.sortingHub})` : ""}،
                      ثم توجّه العمليات مندوب التوصيل حسب المنطقة.
                    </Alert>
                  )}
                  {fromSorting && (
                    <Alert severity="info" sx={{ borderRadius: 2 }}>
                      استلم الطرد من نقطة الفرز{p.sortingHub ? ` (${p.sortingHub})` : ""} ثم وصّله للمستلم.
                    </Alert>
                  )}
                  {p.status === "COURIER_ASSIGNED" && (
                    <Button
                      fullWidth
                      size="large"
                      variant="contained"
                      onClick={() => void handleLifecycleStep(p.orderId, "PARCEL_PICKED_UP")}
                      sx={{ py: 1.5, borderRadius: 2, fontWeight: 800 }}
                    >
                      {fromSorting ? "1. تم الاستلام من الفرز" : "1. استلمت الطرد من المُرسِل"}
                    </Button>
                  )}
                  {toSorting && (p.status === "PARCEL_PICKED_UP" || p.status === "OUT_FOR_DELIVERY") && (
                    <Button
                      fullWidth
                      size="large"
                      variant="contained"
                      color="success"
                      startIcon={<CheckIcon />}
                      onClick={() => void handleHandoverSorting(p.orderId)}
                      sx={{ py: 1.5, borderRadius: 2, fontWeight: 800 }}
                    >
                      2. تم التسليم للفرز
                    </Button>
                  )}
                  {!toSorting &&
                    (p.status === "PARCEL_PICKED_UP" || p.status === "OUT_FOR_DELIVERY") && (
                    <Button
                      fullWidth
                      size="large"
                      variant="contained"
                      color="success"
                      startIcon={<CheckIcon />}
                      onClick={() => void handleLifecycleStep(p.orderId, "DELIVERED")}
                      sx={{ py: 1.5, borderRadius: 2, fontWeight: 800 }}
                    >
                      {fromSorting ? "2. تم التوصيل للشخص المستلم" : "2. سلّمت الطرد للمستلم"}
                    </Button>
                  )}

                  <Button
                    fullWidth
                    variant="outlined"
                    color="error"
                    startIcon={<FailIcon />}
                    onClick={() => { setFailTarget(p); setFailOpen(true); }}
                    sx={{ py: 1.25, borderRadius: 2, fontWeight: 700 }}
                  >
                    تعذر التسليم (مرتجع للمُرسِل)
                  </Button>
                </>
              )}
            </Stack>
      </Stack>
    );
  }

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "#F8FAFC", pb: primaryActive ? 20 : 12 }}>
      <Container maxWidth="xs" sx={{ pt: 2, px: 2 }}>
        <InstallAppPrompt />
        {!online && (
          <Alert severity="warning" sx={{ mb: 2, borderRadius: 2 }}>
            {NO_CONNECTION}
          </Alert>
        )}

        {/* TAB 1: HOME */}
        {tab === "home" && (
          <Stack spacing={2}>
            {/* Driver Header Card */}
            <Card sx={{ borderRadius: 2.5, bgcolor: "#1D41A1", color: "#FFFFFF", border: "none" }}>
              <CardContent sx={{ p: 2.25 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <Avatar
                      src={profile?.avatarUrl || undefined}
                      sx={{ width: 48, height: 48, bgcolor: "#FFFFFF", color: "#1D41A1", fontWeight: 800 }}
                    >
                      {profile?.name?.slice(0, 2) || "ك"}
                    </Avatar>
                    <Box>
                      <Typography variant="subtitle1" fontWeight={800}>
                        {profile?.name || "كابتن التوصيل"}
                      </Typography>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Typography variant="caption" fontWeight={700}>
                          {profile?.completedCount ?? 0} توصيلة مكتملة
                        </Typography>
                        {profile?.ratingAverage != null && (
                          <Stack direction="row" spacing={0.5} alignItems="center">
                            <Rating
                              value={profile.ratingAverage}
                              precision={0.5}
                              readOnly
                              size="small"
                              sx={{ "& .MuiRating-iconEmpty": { color: "rgba(255,255,255,0.35)" } }}
                            />
                            <Typography variant="caption" fontWeight={700}>
                              ({profile.ratingAverage}/5 · {profile.ratingCount ?? 0})
                            </Typography>
                          </Stack>
                        )}
                      </Stack>
                    </Box>
                  </Stack>
                  {dashboard?.supportPhone && (
                    <Button
                      size="small"
                      variant="contained"
                      startIcon={<CallIcon />}
                      href={`tel:${dashboard.supportPhone}`}
                      sx={{ bgcolor: "#FFFFFF", color: "#1D41A1", fontWeight: 800, "&:hover": { bgcolor: "#E8F0FE" }, whiteSpace: "nowrap" }}
                    >
                      العمليات
                    </Button>
                  )}
                </Stack>

                {primaryActive && (
                  <Box
                    sx={{
                      mb: 1,
                      py: 0.75,
                      px: 1.5,
                      borderRadius: 2,
                      bgcolor: "#D97706",
                      color: "#FFFFFF !important",
                      "& *": { color: "#FFFFFF !important" },
                      textAlign: "center",
                      fontWeight: 800,
                      fontSize: "0.85rem",
                    }}
                  >
                    مشغول — لديك توصيل جارٍ، وتعود متاحاً تلقائياً بعد إنهائه
                  </Box>
                )}
                <Stack direction="row" spacing={1}>
                  {[
                    { id: "AVAILABLE" as const, label: "متاح" },
                    { id: "OFFLINE" as const, label: "غير متاح" },
                  ].map((mode) => (
                    <Button
                      key={mode.id}
                      fullWidth
                      size="small"
                      disabled={Boolean(primaryActive)}
                      onClick={() => void handleAvailabilityChange(mode.id)}
                      sx={{
                        borderRadius: 999,
                        fontWeight: 700,
                        bgcolor: availability === mode.id && !primaryActive ? "#FFFFFF" : "rgba(255,255,255,0.16)",
                        color: availability === mode.id && !primaryActive ? "#1D41A1" : "#FFFFFF",
                        "&.Mui-disabled": { color: "rgba(255,255,255,0.55)" },
                        "&:hover": {
                          bgcolor: availability === mode.id ? "#F8FAFC" : "rgba(255,255,255,0.24)",
                        },
                      }}
                    >
                      {mode.label}
                    </Button>
                  ))}
                </Stack>
              </CardContent>
            </Card>

            {/* Shift: shown to the courier, who can stop work for today and resume (same as "unavailable") */}
            <Card variant="outlined" sx={{ borderRadius: 2.5 }}>
              <CardContent sx={{ p: 2 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                  <Box>
                    <Typography variant="body2" color="text.secondary">ورديتك</Typography>
                    <Typography fontWeight={800} dir="ltr" sx={{ textAlign: "right" }}>
                      {profile?.shiftStart ?? "--:--"} – {profile?.shiftEnd ?? "--:--"}
                    </Typography>
                  </Box>
                  <Chip
                    size="small"
                    sx={{ fontWeight: 700 }}
                    color={availability === "OFFLINE" ? "default" : primaryActive ? "warning" : "success"}
                    label={availability === "OFFLINE" ? "الوردية موقوفة اليوم" : primaryActive ? "في توصيل" : "الوردية شغّالة"}
                  />
                </Stack>
                {availability === "OFFLINE" ? (
                  <Button fullWidth variant="contained" onClick={() => void handleAvailabilityChange("AVAILABLE")} sx={{ borderRadius: 2, fontWeight: 800 }}>
                    استئناف الوردية
                  </Button>
                ) : (
                  <Button
                    fullWidth
                    variant="outlined"
                    color="warning"
                    disabled={Boolean(primaryActive)}
                    onClick={() =>
                      showDialog({
                        kind: "warning",
                        title: "إيقاف الشغل وورديتك لليوم؟",
                        message: "لن تصلك طلبات جديدة حتى تستأنف الوردية. يمكنك استئنافها في أي وقت من هنا.",
                        primaryActionLabel: "نعم، أوقف ورديتي",
                        onPrimaryAction: () => void handleAvailabilityChange("OFFLINE"),
                        closeLabel: "تراجع",
                      })
                    }
                    sx={{ borderRadius: 2, fontWeight: 800 }}
                  >
                    إيقاف الشغل وورديتي لليوم
                  </Button>
                )}
                {primaryActive && availability !== "OFFLINE" && (
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.75 }}>
                    أنهِ توصيلك الجاري أولاً ثم يمكنك إيقاف الوردية.
                  </Typography>
                )}
              </CardContent>
            </Card>

            {/* Quick Today Summary */}
            <KpiGrid columns={{ xs: 2 }}>
              <KpiStatCard
                compact
                title="أرباح اليوم"
                value={wallet.todayEarnings}
                unit="₪"
                valueColor="primary.main"
                icon={<WalletIcon color="primary" fontSize="small" />}
              />
              <KpiStatCard
                compact
                title="طرود اليوم"
                value={wallet.todayDeliveredCount}
                icon={<CheckIcon color="success" fontSize="small" />}
              />
            </KpiGrid>

            {declinedCount > 0 && (
              <Typography variant="caption" color="text.secondary" align="center" display="block">
                لديك {declinedCount} طلب اعتذرت عنه بانتظار قرار العمليات
              </Typography>
            )}
            {/* Pending Assigned Orders Awaiting Driver Acceptance */}
            {pendingOrders.length > 0 && (
              <Stack spacing={1.5}>
                <Typography variant="subtitle1" fontWeight={800} color="primary">
                  طلبات موجهة إليك بانتظار موافقتك ({pendingOrders.length})
                </Typography>
                {pendingOrders.map((ord) => (
                    <Card key={ord.orderId} variant="outlined" sx={{ borderRadius: 2.5, borderColor: "warning.main" }}>
                      <CardContent sx={{ p: 2 }}>
                        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                          <Typography fontWeight={800}>{parcelTitle(ord)}</Typography>
                          <Chip
                            size="small"
                            color="primary"
                            label={`أجرتك: ${ord.driverFee} ₪`}
                            sx={{ fontWeight: 800 }}
                          />
                        </Stack>

                        <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#F8FAFC", border: "1px solid #E2E8F0", mb: 1.25 }}>
                          <Typography variant="body2" fontWeight={700} sx={{ mb: 0.5 }}>
                            الغرض: {ord.parcelBrief}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" display="block">
                            نوع الخدمة: {ord.serviceType === "EXPRESS" ? "توصيل سريع" : "توصيل قياسي"}
                            {ord.codAmount > 0 ? ` · تحصيل نقدي: ${ord.codAmount} ₪` : " · مدفوع مسبقاً"}
                          </Typography>
                        </Box>

                        <Stack spacing={0.75} sx={{ mb: 1.5 }}>
                          <Stack direction="row" justifyContent="space-between" alignItems="center">
                            <Box>
                              <Typography variant="caption" color="text.secondary" display="block">
                                <strong>طالب الطلب / الاستلام:</strong> {ord.sender.name} ({ord.sender.phone})
                              </Typography>
                              <Typography variant="caption" color="text.secondary">
                                {ord.sender.address?.area} {ord.sender.address?.details ? `— ${ord.sender.address.details}` : ""}
                              </Typography>
                            </Box>
                            <Button
                              size="small"
                              variant="outlined"
                              startIcon={<CallIcon />}
                              href={`tel:${ord.sender.phone}`}
                            >
                              اتصال
                            </Button>
                          </Stack>
                          <Divider />
                          <Box>
                            {isPickupLeg(ord) ? (
                              <>
                                <Typography variant="caption" color="text.secondary" display="block">
                                  <strong>التسليم إلى:</strong> نقطة الفرز{ord.sortingHub ? ` (${ord.sortingHub})` : ""}
                                </Typography>
                                <Typography variant="caption" color="text.secondary" display="block">
                                  {ord.sortingAddress || "لم تحدد العمليات عنوان النقطة بعد"}
                                </Typography>
                                {ord.sortingContactName && (
                                  <Typography variant="caption" color="text.secondary" display="block">
                                    المسؤول: {ord.sortingContactName}{ord.sortingPhone ? ` (${ord.sortingPhone})` : ""}
                                  </Typography>
                                )}
                              </>
                            ) : (
                              <>
                                <Typography variant="caption" color="text.secondary" display="block">
                                  <strong>المستلم / التسليم:</strong> {ord.recipient.name} ({ord.recipient.phone})
                                </Typography>
                                <Typography variant="caption" color="text.secondary">
                                  {ord.recipient.address?.area} {ord.recipient.address?.details ? `— ${ord.recipient.address.details}` : ""}
                                </Typography>
                              </>
                            )}
                          </Box>
                        </Stack>

                        {ord.courierAccept === "REJECT_PENDING" ? (
                          <Alert severity="warning" sx={{ borderRadius: 2 }}>
                            تم إرسال طلب الرفض ({ord.failureReason || "—"}) — بانتظار موافقة الإدارة/العمليات.
                          </Alert>
                        ) : (
                          <Stack direction="row" spacing={1}>
                            <Button
                              fullWidth
                              variant="contained"
                              color="primary"
                              onClick={() => void handleRespondAssignment(ord.orderId, "ACCEPTED")}
                              sx={{ fontWeight: 800 }}
                            >
                              قبول الطلب وبدء التوصيل
                            </Button>
                            <Button
                              variant="outlined"
                              color="error"
                              onClick={() => void handleRespondAssignment(ord.orderId, "REJECTED")}
                              sx={{ fontWeight: 700 }}
                            >
                              رفض
                            </Button>
                          </Stack>
                        )}
                      </CardContent>
                    </Card>
                  ))}
              </Stack>
            )}

            {/* Every accepted parcel, each with its own page for pickup and delivery */}
            {primaryActive ? (
              <Stack spacing={1.5}>
                {acceptedOrders.length > 1 && (
                  <Typography variant="subtitle1" fontWeight={800} color="primary">
                    طرودك النشطة ({acceptedOrders.length}) — افتح كل طرد لإتمام استلامه وتوصيله
                  </Typography>
                )}
                {acceptedOrders.map((ord) => (
                  <Card key={ord.orderId} variant="outlined" sx={{ borderRadius: 2, borderColor: "primary.main" }}>
                    <CardContent sx={{ p: 2.25 }}>
                      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                        <Typography fontWeight={800}>{parcelTitle(ord)}</Typography>
                        <Chip size="small" label={stageLabel(ord).label} color={stageLabel(ord).color} />
                      </Stack>
                      <Typography variant="body2" fontWeight={700} sx={{ mb: 0.5 }}>
                        {routeLine(ord)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" display="block">
                        {ord.sortingStage === "SORTED_FOR_DELIVERY" ? (
                          <>الاستلام من: <strong>نقطة الفرز{ord.sortingHub ? ` (${ord.sortingHub})` : ""}</strong>{ord.sortingAddress ? ` — ${ord.sortingAddress}` : ""}</>
                        ) : (
                          <>طالب الطلب: <strong>{ord.sender.name}</strong> ({ord.sender.phone})</>
                        )}
                      </Typography>
                      {!isPickupLeg(ord) && (
                        <Typography variant="caption" color="text.secondary" display="block">
                          المستلم: <strong>{ord.recipient.name}</strong> — {placeText(ord.recipient.address)}
                        </Typography>
                      )}
                      <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
                        {ord.parcelBrief} · أجرتك: <strong>{ord.driverFee} ₪</strong>
                      </Typography>
                      <Button
                        fullWidth
                        size="large"
                        variant="contained"
                        onClick={() => setActiveParcel(ord)}
                        sx={{ borderRadius: 2, py: 1.25, fontWeight: 800 }}
                      >
                        {acceptedOrders.length > 1 ? "فتح تفاصيل هذا الطرد" : "الدخول لتفاصيل الطرد النشط"}
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </Stack>
            ) : pendingOrders.length > 0 ? null : (
              <Card variant="outlined" sx={{ borderRadius: 2 }}>
                <CardContent sx={{ p: 2.5, textAlign: "center" }}>
                  <ParcelIcon color="primary" sx={{ fontSize: 36, mb: 1 }} />
                  <Typography fontWeight={800} gutterBottom>
                    لا يوجد طرد نشط حالياً
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    تصفح الطلبات المتاحة لقبول طرد جديد والبدء بالتوصيل.
                  </Typography>
                  <Button
                    fullWidth
                    variant="contained"
                    onClick={() => setTab("available")}
                    sx={{ borderRadius: 2, fontWeight: 700 }}
                  >
                    عرض الطلبات المتاحة ({availableOrders.length})
                  </Button>
                </CardContent>
              </Card>
            )}
          </Stack>
        )}

        {/* TAB 2: AVAILABLE PARCELS */}
        {tab === "available" && (
          <Stack spacing={2}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="h6" fontWeight={800}>
                الطرود المتاحة للقبول
              </Typography>
              <Chip
                size="small"
                icon={<CarIcon fontSize="small" />}
                label={VEHICLE_LABELS[profile?.vehicleType || "CAR"] ?? "سيارة"}
                variant="outlined"
              />
            </Stack>

            {availableOrders.map((ord) => (
              <Card key={ord.orderId} variant="outlined" sx={{ borderRadius: 2 }}>
                <CardContent sx={{ p: 2.25 }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                    <Typography fontWeight={800}>{parcelTitle(ord)}</Typography>
                    <Typography fontWeight={800} color="primary">
                      {ord.driverFee} ₪
                    </Typography>
                  </Stack>

                  <Typography variant="body2" fontWeight={700} sx={{ mb: 0.75 }}>
                    {routeLine(ord)}
                  </Typography>

                  <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1.75 }}>
                    <Chip size="small" label={ord.parcelBrief} variant="outlined" />
                    {ord.codAmount > 0 ? (
                      <Chip size="small" label={`تحصيل COD: ${ord.codAmount} ₪`} color="warning" />
                    ) : (
                      <Chip size="small" label="مدفوع مسبقاً" color="success" variant="outlined" />
                    )}
                  </Stack>

                  <Button
                    fullWidth
                    size="large"
                    variant="contained"
                    onClick={() => void handleAcceptOrder(ord.orderId)}
                    sx={{ borderRadius: 2, py: 1.25, fontWeight: 800 }}
                  >
                    قبول الطلب
                  </Button>
                </CardContent>
              </Card>
            ))}

            {availableOrders.length === 0 && (
              <Card variant="outlined" sx={{ borderRadius: 2 }}>
                <CardContent sx={{ p: 3, textAlign: "center" }}>
                  <Typography color="text.secondary">
                    لا توجد طرود متاحة في منطقتك حالياً.
                  </Typography>
                </CardContent>
              </Card>
            )}
          </Stack>
        )}

        {/* TAB 3: WALLET */}
        {tab === "wallet" && (
          <Stack spacing={2}>
            <Typography variant="h6" fontWeight={800}>
              أرباحي والمحفظة
            </Typography>

            <Card sx={{ borderRadius: 2.5, bgcolor: "#1D41A1", color: "#FFFFFF", border: "none" }}>
              <CardContent sx={{ p: 2.25 }}>
                <Typography variant="caption" sx={{ opacity: 0.9 }}>
                  رصيد أرباح السائق (مستحقاتك الصافية)
                </Typography>
                <Typography variant="h4" fontWeight={800} sx={{ my: 0.75 }}>
                  {wallet.earningsBalance} ₪
                </Typography>
                {(wallet.sortingLegTotal ?? 0) > 0 && (
                  <Typography variant="caption" sx={{ display: "block", mb: 1, opacity: 0.9 }}>
                    يشمل {wallet.sortingLegTotal} ₪ من توصيل الطرود إلى نقاط الفرز
                  </Typography>
                )}
                {(wallet.deductedTotal ?? 0) > 0 && (
                  <Typography variant="caption" sx={{ display: "block", mb: 1, opacity: 0.9 }}>
                    بعد خصم {wallet.deductedTotal} ₪ (تفاصيل الخصومات في الأسفل)
                  </Typography>
                )}
                {(() => {
                  const nextAllowedMs = profile?.nextPayoutAllowedAt
                    ? new Date(profile.nextPayoutAllowedAt).getTime()
                    : 0;
                  const weeklyLocked = nextAllowedMs > Date.now();
                  return (
                    <>
                      <Button
                        fullWidth
                        variant="contained"
                        disabled={wallet.earningsBalance <= 0 || weeklyLocked}
                        onClick={() => {
                          void (async () => {
                            const res = await fetch("/api/courier/payout", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ courierId, amount: wallet.earningsBalance }),
                            });
                            const d = await res.json();
                            showDialog({
                              kind: d.ok ? "success" : "error",
                              title: d.ok ? "تم إرسال طلب الصرف" : "تعذر إرسال الطلب",
                              message: d.messageAr ?? "تم إرسال طلب صرف الأرباح للإدارة",
                            });
                            if (d.ok) await loadDashboard();
                          })();
                        }}
                        sx={{
                          bgcolor: "#FFFFFF",
                          color: "#1D41A1",
                          fontWeight: 800,
                          borderRadius: 2,
                          "&:hover": { bgcolor: "#F8FAFC" },
                        }}
                      >
                        {weeklyLocked ? "تم إرسال طلب الصرف هذا الأسبوع" : "طلب صرف الأرباح (مرة أسبوعياً)"}
                      </Button>
                      {weeklyLocked && profile?.nextPayoutAllowedAt && (
                        <Typography variant="caption" sx={{ display: "block", mt: 0.75, opacity: 0.9 }}>
                          الطلب القادم متاح بتاريخ: {new Date(profile.nextPayoutAllowedAt).toLocaleDateString("ar-PS")}
                        </Typography>
                      )}
                    </>
                  );
                })()}
              </CardContent>
            </Card>

            {(wallet.payouts?.length ?? 0) > 0 && (
              <Card variant="outlined" sx={{ borderRadius: 2, borderColor: "#A7F3D0" }}>
                <CardContent sx={{ p: 2 }}>
                  <Typography fontWeight={800} sx={{ mb: 1 }}>
                    إشعارات تسديد المستحقات ({wallet.payouts?.length ?? 0})
                  </Typography>
                  <Stack spacing={1.25} divider={<Box sx={{ borderTop: "1px solid #E2E8F0" }} />}>
                    {wallet.payouts?.map((p) => (
                      <Box key={p.id}>
                        <Stack direction="row" justifyContent="space-between" alignItems="center">
                          <Typography variant="body2" fontWeight={800} color="success.main">
                            +{p.amount} ₪ (تم التحويل)
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {new Date(p.createdAt).toLocaleDateString("ar-PS")}
                          </Typography>
                        </Stack>
                        {p.note && (
                          <Typography variant="caption" color="text.secondary" display="block">
                            {p.note}
                          </Typography>
                        )}
                        {p.receiptUrl && (
                          <Box sx={{ mt: 0.75 }}>
                            <Box
                              component="img"
                              src={p.receiptUrl}
                              alt="إشعار تسديد المستحقات"
                              sx={{ maxHeight: 110, borderRadius: 1.5, border: "1px solid #E2E8F0", display: "block", mb: 0.5 }}
                            />
                            <Button size="small" href={p.receiptUrl} target="_blank" rel="noreferrer" sx={{ p: 0, minWidth: 0 }}>
                              فتح إشعار التسديد
                            </Button>
                          </Box>
                        )}
                      </Box>
                    ))}
                  </Stack>
                </CardContent>
              </Card>
            )}

            {(wallet.returnFees?.length ?? 0) > 0 && (
              <Card variant="outlined" sx={{ borderRadius: 2, borderColor: "#86EFAC" }}>
                <CardContent sx={{ p: 2 }}>
                  <Typography fontWeight={800} sx={{ mb: 1 }}>
                    أجور المرتجعات (مضافة لمحفظتك)
                  </Typography>
                  <Stack spacing={1} divider={<Box sx={{ borderTop: "1px solid #E2E8F0" }} />}>
                    {wallet.returnFees?.map((r) => (
                      <Stack key={r.orderId} direction="row" justifyContent="space-between" alignItems="center">
                        <Box>
                          <Typography variant="body2" fontWeight={800}>{r.trackingNumber}</Typography>
                          {r.at && <Typography variant="caption" color="text.secondary">{new Date(r.at).toLocaleDateString("ar-PS")}</Typography>}
                        </Box>
                        <Typography fontWeight={800} color="success.main">+{r.amount} ₪</Typography>
                      </Stack>
                    ))}
                  </Stack>
                </CardContent>
              </Card>
            )}

            {(wallet.deductions?.length ?? 0) > 0 && (
              <Card variant="outlined" sx={{ borderRadius: 2, borderColor: "#FCA5A5" }}>
                <CardContent sx={{ p: 2 }}>
                  <Typography fontWeight={800} sx={{ mb: 1 }}>
                    الخصومات من محفظتك
                  </Typography>
                  <Stack spacing={1.25} divider={<Box sx={{ borderTop: "1px solid #E2E8F0" }} />}>
                    {wallet.deductions?.map((d) => (
                      <Box key={d.id} sx={{ opacity: d.voidedAt ? 0.55 : 1 }}>
                        <Stack direction="row" justifyContent="space-between" alignItems="center">
                          <Typography variant="body2" fontWeight={800}>
                            {d.trackingNumber}
                          </Typography>
                          <Typography
                            fontWeight={800}
                            color={d.voidedAt ? "text.secondary" : "error"}
                            sx={{ textDecoration: d.voidedAt ? "line-through" : "none" }}
                          >
                            -{d.amount} ₪
                          </Typography>
                        </Stack>
                        {d.parcelBrief && (
                          <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                            الطرد: {d.parcelBrief}
                          </Typography>
                        )}
                        <Typography variant="body2">
                          {DEDUCTION_REASON_LABEL[d.reason]} — {d.note}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {new Date(d.createdAt).toLocaleDateString("ar-PS")}
                          {d.voidedAt ? " · تم إلغاء الخصم وأُعيد المبلغ" : ""}
                        </Typography>
                      </Box>
                    ))}
                  </Stack>
                </CardContent>
              </Card>
            )}

            <Stack direction="row" spacing={1}>
              {[
                { id: "TODAY" as const, label: "اليوم" },
                { id: "WEEK" as const, label: "الأسبوع" },
                { id: "MONTH" as const, label: "الشهر" },
              ].map((p) => (
                <Chip
                  key={p.id}
                  label={p.label}
                  clickable
                  onClick={() => setWalletPeriod(p.id)}
                  color={walletPeriod === p.id ? "primary" : "default"}
                  variant={walletPeriod === p.id ? "filled" : "outlined"}
                  sx={{ flex: 1, fontWeight: 700 }}
                />
              ))}
            </Stack>

            <Card variant="outlined" sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 2 }}>
                <Stack direction="row" justifyContent="space-between" sx={{ mb: 1 }}>
                  <Typography variant="body2" color="text.secondary">إجمالي الأرباح</Typography>
                  <Typography fontWeight={800}>{periodEarnings} ₪</Typography>
                </Stack>
                <Stack direction="row" justifyContent="space-between" sx={{ mb: 1 }}>
                  <Typography variant="body2" color="text.secondary">عدد الطرود</Typography>
                  <Typography fontWeight={800}>{periodOrders.length}</Typography>
                </Stack>
                <Stack direction="row" justifyContent="space-between">
                  <Typography variant="body2" color="text.secondary">متوسط الأجر للطلب</Typography>
                  <Typography fontWeight={800}>{periodAvg} ₪</Typography>
                </Stack>
              </CardContent>
            </Card>
          </Stack>
        )}

        {/* TAB 4: HISTORY */}
        {tab === "history" && (
          <Stack spacing={2}>
            <Typography variant="h6" fontWeight={800}>
              سجل التوصيلات
            </Typography>

            <Stack direction="row" spacing={1}>
              {[
                { id: "ALL" as const, label: "الكل" },
                { id: "DELIVERED" as const, label: "تم تسليمها" },
                { id: "FAILED" as const, label: "مرتجعة وملغاة" },
              ].map((f) => (
                <Chip
                  key={f.id}
                  label={f.label}
                  clickable
                  onClick={() => setHistoryFilter(f.id)}
                  color={historyFilter === f.id ? "primary" : "default"}
                  variant={historyFilter === f.id ? "filled" : "outlined"}
                  sx={{ fontWeight: 700 }}
                />
              ))}
            </Stack>

            {(dashboard?.redirectedOrders ?? []).map((r) => (
              <Card key={`redirect-${r.orderId}-${r.at}`} variant="outlined" sx={{ borderRadius: 2, bgcolor: "#F8FAFC" }}>
                <CardContent sx={{ p: 2 }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <Typography fontWeight={800}>{r.route || "طرد"}</Typography>
                    <Chip size="small" color="warning" label="تم توجيه لمندوب ثاني" sx={{ fontWeight: 700 }} />
                  </Stack>
                  {r.route && <Typography variant="body2" color="text.secondary">{r.route}</Typography>}
                </CardContent>
              </Card>
            ))}

            {filteredHistory.map((ord) => (
              <Card key={ord.orderId} variant="outlined" sx={{ borderRadius: 2 }}>
                <CardContent sx={{ p: 2 }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                    <Typography fontWeight={800}>{parcelTitle(ord)}</Typography>
                    <Chip
                      size="small"
                      label={stageLabel(ord).label}
                      color={stageLabel(ord).color}
                    />
                  </Stack>
                  <Typography variant="body2" sx={{ mb: 0.5 }}>
                    {routeLine(ord)}
                  </Typography>
                  <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <Typography variant="caption" color="text.secondary">
                      {new Date(ord.createdAt).toLocaleString("ar-EG")}
                    </Typography>
                    <Typography fontWeight={800} color="primary">
                      {ord.driverFee} ₪
                    </Typography>
                  </Stack>
                </CardContent>
              </Card>
            ))}

            {filteredHistory.length === 0 && (
              <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 4 }}>
                لا توجد طلبات سابقة ضمن هذا الفلتر.
              </Typography>
            )}
          </Stack>
        )}

        {/* TAB 5: PROFILE & SETTINGS */}
        {tab === "profile" && (
          <Stack spacing={2}>
            <Typography variant="h6" fontWeight={800}>
              حسابي والإعدادات الميدانية
            </Typography>

            <Card sx={{ borderRadius: 3, overflow: "hidden", border: "1px solid #CBD5E1", boxShadow: "0 4px 14px rgba(15,23,42,0.08)" }}>
              <Box sx={{ bgcolor: "#1D41A1", color: "#FFFFFF", px: 2.25, py: 1.5 }}>
                <Typography fontWeight={900} fontSize="1.05rem">
                  بيانات السائق والمركبة
                </Typography>
              </Box>
              <CardContent sx={{ p: 2.25 }}>
                <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 2 }}>
                  <Avatar
                    src={profile?.avatarUrl || undefined}
                    sx={{ width: 84, height: 84, fontWeight: 800, border: "3px solid #1D41A1" }}
                  >
                    {profile?.name?.slice(0, 2) || "ك"}
                  </Avatar>
                  <Stack spacing={0.75}>
                    <Typography fontWeight={900} fontSize="1.15rem">
                      {profile?.name || "—"}
                    </Typography>
                    <Stack direction="row" spacing={1}>
                      <Button size="small" variant="outlined" disabled={savingPhoto} onClick={() => photoInput.current?.click()}>
                        {profile?.avatarUrl ? "تغيير صورتي" : "إضافة صورتي"}
                      </Button>
                      {profile?.avatarUrl && (
                        <Button size="small" color="error" disabled={savingPhoto} onClick={() => void savePhoto("")}>
                          إزالة
                        </Button>
                      )}
                    </Stack>
                    <input
                      ref={photoInput}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void compressAvatar(file).then(savePhoto).catch(() => showToast("تعذر قراءة الصورة", "error"));
                      }}
                    />
                  </Stack>
                </Stack>

                <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1.25 }}>
                  {[
                    ["الهاتف", profile?.phone || "—"],
                    ["منطقة العمل", profile?.zone || "غزة"],
                    ["نوع المركبة", VEHICLE_LABELS[profile?.vehicleType || "CAR"] ?? "سيارة"],
                    ["اسم المركبة", profile?.vehicleName || "تحددها الإدارة"],
                  ].map(([label, value]) => (
                    <Box key={label} sx={{ bgcolor: "#F1F5F9", borderRadius: 2, px: 1.5, py: 1 }}>
                      <Typography variant="caption" color="text.secondary" display="block">
                        {label}
                      </Typography>
                      <Typography fontWeight={800}>{value}</Typography>
                    </Box>
                  ))}
                </Box>

                <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 1.75 }}>
                  <Typography variant="body2" fontWeight={700}>
                    التقييم الإجمالي:
                  </Typography>
                  {profile?.ratingAverage != null ? (
                    <>
                      <Rating value={profile.ratingAverage} precision={0.5} readOnly size="small" />
                      <Typography variant="caption" color="text.secondary">
                        ({profile.ratingAverage}/5 · {profile.ratingCount ?? 0} تقييم)
                      </Typography>
                    </>
                  ) : (
                    <Typography variant="caption" color="text.secondary">
                      لا توجد تقييمات بعد
                    </Typography>
                  )}
                </Stack>
              </CardContent>
            </Card>

            <Card variant="outlined" sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 2.25 }}>
                <Stack spacing={1.25}>
                  <Typography fontWeight={800}>البيانات البنكية والمحفظة لاستلام الأرباح</Typography>
                  <TextField
                    fullWidth
                    size="small"
                    label="اسم البنك"
                    placeholder="مثال: بنك فلسطين"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                  />
                  <TextField
                    fullWidth
                    size="small"
                    label="رقم الحساب البنكي / IBAN"
                    value={bankAccountNumber}
                    onChange={(e) => setBankAccountNumber(e.target.value)}
                  />
                  <TextField
                    fullWidth
                    size="small"
                    label="رقم المحفظة الإلكترونية (PalPay / Jawwal Pay)"
                    value={walletNumber}
                    onChange={(e) => setWalletNumber(e.target.value)}
                  />
                  <Button
                    variant="contained"
                    disabled={savingBank}
                    onClick={() => {
                      setSavingBank(true);
                      void (async () => {
                        try {
                          const r = await fetch("/api/courier/bank", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ courierId, bankName, bankAccountNumber, walletNumber }),
                          });
                          const d = await r.json();
                          showToast(d.messageAr ?? "تم حفظ البيانات البنكية", d.ok ? "success" : "error");
                        } finally {
                          setSavingBank(false);
                        }
                      })();
                    }}
                  >
                    حفظ البيانات البنكية
                  </Button>
                </Stack>
              </CardContent>
            </Card>

            <Card variant="outlined" sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 2.25 }}>
                <Stack spacing={2}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <Stack direction="row" spacing={1} alignItems="center">
                      <SoundIcon color="primary" fontSize="small" />
                      <Typography variant="body2" fontWeight={700}>
                        إشعارات الجهاز الفورية (PWA Push)
                      </Typography>
                    </Stack>
                    <Button
                      size="small"
                      variant={pushPermission === "granted" ? "contained" : "outlined"}
                      onClick={() => void requestPushPermission()}
                    >
                      {pushPermission === "granted" ? "مفعّلة" : "تفعيل"}
                    </Button>
                  </Stack>

                  <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <Stack direction="row" spacing={1} alignItems="center">
                      <SoundIcon color="primary" fontSize="small" />
                      <Typography variant="body2" fontWeight={700}>
                        صوت إشعار الطلب الجديد
                      </Typography>
                    </Stack>
                    <Switch
                      checked={soundEnabled}
                      onChange={(e) => setSoundEnabled(e.target.checked)}
                    />
                  </Stack>

                </Stack>
              </CardContent>
            </Card>

            <Card variant="outlined" sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 2.25 }}>
                <Stack spacing={1.25}>
                  <Typography fontWeight={800}>بلاغات الصيانة والإجازة</Typography>
                  <Stack direction="row" spacing={1}>
                    <TextField
                      fullWidth
                      size="small"
                      placeholder="وصف عطل المركبة..."
                      value={maintText}
                      onChange={(e) => setMaintText(e.target.value)}
                    />
                    <Button
                      variant="outlined"
                      startIcon={<MaintIcon />}
                      onClick={() => {
                        if (!maintText.trim()) return;
                        void (async () => {
                          const r = await fetch("/api/courier/maintenance", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ courierId, description: maintText }),
                          });
                          const d = await r.json();
                          if (d.ok) {
                            setMaintText("");
                            showDialog({
                              kind: "success",
                              title: "تم إرسال البلاغ",
                              message: "تم إرسال بلاغ الصيانة إلى فريق الإدارة بنجاح.",
                            });
                          }
                        })();
                      }}
                    >
                      صيانة
                    </Button>
                  </Stack>
                  <Stack direction="row" spacing={1}>
                    <TextField
                      fullWidth
                      size="small"
                      placeholder="طلب إجازة أو تغيير دوام..."
                      value={leaveText}
                      onChange={(e) => setLeaveText(e.target.value)}
                    />
                    <Button
                      variant="outlined"
                      onClick={() => {
                        if (!leaveText.trim()) return;
                        void (async () => {
                          const r = await fetch("/api/courier/leave", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ courierId, requestType: "LEAVE", details: leaveText }),
                          });
                          const d = await r.json();
                          if (d.ok) {
                            setLeaveText("");
                            showDialog({
                              kind: "success",
                              title: "تم إرسال الطلب",
                              message: "تم إرسال طلب الإجازة / تعديل الدوام إلى الإدارة بنجاح.",
                            });
                          }
                        })();
                      }}
                    >
                      إرسال
                    </Button>
                  </Stack>
                </Stack>
              </CardContent>
            </Card>

            <Button
              fullWidth
              variant="outlined"
              startIcon={<SupportIcon />}
              href="tel:0599000000"
              sx={{ borderRadius: 2, py: 1.25, fontWeight: 700 }}
            >
              التواصل مع الدعم الفني للعمليات
            </Button>

            <Button
              fullWidth
              variant="outlined"
              color="error"
              startIcon={<LogoutIcon />}
              onClick={() => void logoutFromPortal("/login/courier")}
              sx={{ borderRadius: 2, py: 1.25, fontWeight: 700 }}
            >
              تسجيل الخروج
            </Button>
          </Stack>
        )}
      </Container>

      {/* Floating Active Order Bar (above Bottom Navigation) */}
      {primaryActive && !activeParcel && (
        <Paper
          elevation={6}
          onClick={() => setActiveParcel(primaryActive)}
          sx={{
            position: "fixed",
            bottom: 92,
            left: "50%",
            transform: "translateX(-50%)",
            width: "min(416px, calc(100% - 24px))",
            bgcolor: "#1D41A1",
            color: "#FFFFFF",
            borderRadius: 2,
            px: 2,
            py: 1.25,
            cursor: "pointer",
            zIndex: 29,
          }}
        >
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Box>
              <Typography variant="caption" fontWeight={800} sx={{ color: "#FFC700", display: "block" }}>
                {acceptedOrders.length > 1 ? `طرودك النشطة (${acceptedOrders.length}) · ` : "طرد نشط · "}{parcelTitle(primaryActive)}
              </Typography>
              <Typography variant="body2" fontWeight={700}>
                {routeLine(primaryActive)}
              </Typography>
            </Box>
            <Box sx={{ textAlign: "left" }}>
              <Typography variant="subtitle2" fontWeight={800}>
                {primaryActive.driverFee} ₪
              </Typography>
              <Typography variant="caption" sx={{ opacity: 0.9 }}>
                {primaryActive.codAmount > 0 ? `COD ${primaryActive.codAmount}₪` : "مدفوع"}
              </Typography>
            </Box>
          </Stack>
        </Paper>
      )}

      {/* Floating Pill 5-Tab Bottom Navigation */}
      <Paper
        elevation={0}
        sx={{
          position: "fixed",
          bottom: 14,
          left: "50%",
          transform: "translateX(-50%)",
          width: "min(416px, calc(100% - 24px))",
          borderRadius: 999,
          bgcolor: "#FFFFFF",
          border: "1px solid #E2E8F0",
          boxShadow: "0 10px 28px rgba(15, 23, 42, 0.12)",
          px: 1,
          py: 0.75,
          display: "grid",
          gridTemplateColumns: "repeat(5, 1fr)",
          zIndex: 30,
        }}
      >
        {[
          { key: "home" as const, label: "الرئيسية", icon: <HomeIcon fontSize="small" /> },
          { key: "available" as const, label: "المتاحة", icon: <ParcelIcon fontSize="small" /> },
          { key: "wallet" as const, label: "أرباحي", icon: <WalletIcon fontSize="small" /> },
          { key: "history" as const, label: "السجل", icon: <HistoryIcon fontSize="small" /> },
          { key: "profile" as const, label: "حسابي", icon: <ProfileIcon fontSize="small" /> },
        ].map((item) => {
          const active = tab === item.key;
          return (
            <Box
              key={item.key}
              onClick={() => setTab(item.key)}
              sx={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                cursor: "pointer",
              }}
            >
              <Box
                sx={{
                  width: 36,
                  height: 36,
                  borderRadius: "50%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  bgcolor: active ? "primary.main" : "transparent",
                  color: active ? "#FFFFFF" : "#334155",
                  transition: "all 0.2s ease",
                }}
              >
                {item.icon}
              </Box>
              <Typography
                variant="caption"
                fontWeight={active ? 800 : 600}
                sx={{ fontSize: "0.7rem", mt: 0.25, color: active ? "#0F172A" : "#334155" }}
              >
                {item.label}
              </Typography>
            </Box>
          );
        })}
      </Paper>

      {/* Active Parcel Flow Drawer */}
      <Drawer
        anchor="bottom"
        open={Boolean(activeParcel)}
        onClose={() => setActiveParcel(null)}
        PaperProps={{
          sx: {
            maxWidth: 440,
            mx: "auto",
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            maxHeight: "92vh",
            p: 2.5,
          },
        }}
      >
        {activeParcel && (() => {
          // Several accepted parcels are all shown together, each with its own buttons.
          const together = activeParcel.courierAccept !== "PENDING" && acceptedOrders.length > 1;
          const parcels = together ? acceptedOrders : [activeParcel];
          return (
            <Stack spacing={2}>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Stack direction="row" spacing={1} alignItems="center">
                  <IconButton size="small" onClick={() => setActiveParcel(null)}>
                    <ArrowBackIcon />
                  </IconButton>
                  <Typography variant="h6" fontWeight={800}>
                    {together ? `طرودك النشطة (${parcels.length})` : parcelTitle(activeParcel)}
                  </Typography>
                </Stack>
                {!together && (
                  <Chip size="small" label={stageLabel(activeParcel).label} color={stageLabel(activeParcel).color} />
                )}
              </Stack>
              {parcels.map((p, index) =>
                together ? (
                  <Box key={p.orderId} sx={{ border: "2px solid #1D41A1", borderRadius: 3, p: 1.5 }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
                      <Typography fontWeight={900}>
                        {index + 1}. {parcelTitle(p)}
                      </Typography>
                      <Chip size="small" label={stageLabel(p).label} color={stageLabel(p).color} />
                    </Stack>
                    {renderParcel(p)}
                  </Box>
                ) : (
                  renderParcel(p)
                ),
              )}
            </Stack>
          );
        })()}
      </Drawer>

      {/* Delivery Failed Reasons Dialog */}
      <Dialog open={failOpen} onClose={() => setFailOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>سبب تعذر التسليم</DialogTitle>
        <DialogContent>
          <Stack spacing={1} sx={{ mt: 1 }}>
            {FAIL_REASONS.map((reason) => (
              <Button
                key={reason}
                fullWidth
                variant={failReason === reason ? "contained" : "outlined"}
                color={failReason === reason ? "error" : "inherit"}
                onClick={() => setFailReason(reason)}
                sx={{ justifyContent: "flex-start", py: 1.25 }}
              >
                {reason}
              </Button>
            ))}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setFailOpen(false)}>رجوع</Button>
          <Button variant="contained" color="error" onClick={() => void handleConfirmFail()}>
            تحويل لمرتجع
          </Button>
        </DialogActions>
      </Dialog>

      {/* New assignment: one request, even when several orders were handed over together */}
      <Dialog
        open={assignmentBatch.length > 0 && !rejectTargetOrderId && !rejectBatchIds}
        onClose={(_e, reason) => {
          if (reason === "backdropClick" || reason === "escapeKeyDown") return;
        }}
        fullWidth
        maxWidth={false}
        PaperProps={{ sx: { width: "88vw", maxWidth: 380, borderRadius: 3, m: 1, overflow: "hidden", maxHeight: "92vh" } }}
      >
        {assignmentBatch.length > 0 && (() => {
          const batch = assignmentBatch;
          const many = batch.length > 1;
          const totalFee = batch.reduce((sum, o) => sum + (Number(o.driverFee) || 0), 0);
          const totalCod = batch.reduce((sum, o) => sum + (Number(o.codAmount) || 0), 0);
          return (
            <>
              <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 1.5, pt: 1.25 }}>
                <Stack direction="row" alignItems="center" spacing={0.75}>
                  <BellIcon color="primary" fontSize="small" />
                  <Box>
                    <Typography sx={{ fontSize: 15, fontWeight: 900, lineHeight: 1.2 }}>
                      {many ? `${batch.length} طلبات مسندة إليك` : "طلب مسند إليك"}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {many ? "ردّ واحد على الكل" : parcelTitle(batch[0])}
                    </Typography>
                  </Box>
                </Stack>
                <IconButton size="small" onClick={() => setPostponedIds((cur) => [...cur, ...batch.map((o) => o.orderId)])}>
                  <CloseIcon fontSize="small" />
                </IconButton>
              </Stack>
              <Box sx={{ px: 1.5, pt: 1, overflowY: "auto", flex: 1 }}>
                <Stack spacing={1.5}>
                  {batch.map((ord, index) => {
                    const fromSortingPoint = ord.sortingStage === "SORTED_FOR_DELIVERY";
                    const rows = [
                      { label: "الغرض", value: ord.parcelBrief },
                      { label: "الخدمة", value: ord.serviceType === "EXPRESS" ? "توصيل سريع" : "توصيل قياسي" },
                      fromSortingPoint
                        ? { label: "الاستلام من", value: `نقطة الفرز${ord.sortingHub ? ` (${ord.sortingHub})` : ""}${ord.sortingAddress ? ` — ${ord.sortingAddress}` : ""}` }
                        : { label: "الاستلام من", value: `${ord.sender.name} — ${placeText(ord.sender.address)}` },
                      ...((fromSortingPoint || isPickupLeg(ord)) && ord.sortingContactName
                        ? [{ label: "مسؤول النقطة", value: `${ord.sortingContactName}${ord.sortingPhone ? ` — ${ord.sortingPhone}` : ""}` }]
                        : []),
                      isPickupLeg(ord)
                        ? { label: "التسليم إلى", value: sortingPointText(ord) }
                        : { label: "التسليم إلى", value: `${ord.recipient.name} — ${placeText(ord.recipient.address)}` },
                    ];
                    return (
                      <Box key={ord.orderId} sx={many ? { border: "1px solid #E2E8F0", borderRadius: 2, p: 1.25 } : undefined}>
                        {many && (
                          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                            <Typography variant="body2" fontWeight={900}>
                              الطلب {index + 1} · {parcelTitle(ord)}
                            </Typography>
                            <Chip size="small" color="primary" label={`${ord.driverFee} ₪`} sx={{ fontWeight: 800 }} />
                          </Stack>
                        )}
                        <Typography variant="body2" fontWeight={800} sx={{ bgcolor: "action.hover", borderRadius: 2, px: 1.25, py: 0.75, mb: 0.75 }}>
                          {routeLine(ord)}
                        </Typography>
                        <Stack spacing={0.5}>
                          {rows.map((r) => (
                            <Stack key={r.label} direction="row" justifyContent="space-between" alignItems="center" spacing={1}
                              sx={{ bgcolor: "action.hover", borderRadius: 1.5, px: 1.25, py: 0.5 }}>
                              <Typography variant="caption" color="text.secondary">{r.label}</Typography>
                              <Typography variant="body2" fontWeight={700} sx={{ textAlign: "end" }}>{r.value}</Typography>
                            </Stack>
                          ))}
                        </Stack>
                        {many && ord.codAmount > 0 && (
                          <Typography variant="caption" display="block" fontWeight={800} color="warning.main" sx={{ mt: 0.5 }}>
                            تحصيل نقدي: {ord.codAmount} ₪
                          </Typography>
                        )}
                      </Box>
                    );
                  })}
                </Stack>
              </Box>
              <Box sx={{ px: 1.5, pt: 1, pb: 1.25 }}>
                <Stack direction="row" alignItems="center" justifyContent="space-between"
                  sx={{ bgcolor: "#e8f0fe", border: "1px solid #b6ccf5", borderRadius: 2, px: 1.5, py: 0.6 }}>
                  <Typography variant="body2" fontWeight={700}>{many ? "إجمالي أجرتك" : "أجرتك"}</Typography>
                  <Typography sx={{ fontSize: 22, fontWeight: 900, lineHeight: 1.1 }} color="primary">{totalFee} ₪</Typography>
                </Stack>
                {totalCod > 0 && (
                  <Typography variant="caption" display="block" align="center" fontWeight={800} color="warning.main" sx={{ mt: 0.5 }}>
                    {many ? "إجمالي التحصيل النقدي" : "تحصيل نقدي"}: {totalCod} ₪
                  </Typography>
                )}
                <Typography variant="caption" display="block" align="center" color="text.secondary" sx={{ mt: 0.5 }}>
                  {many ? "أُسندت إليك هذه الطلبات مباشرة من العمليات" : "أُسند إليك هذا الطلب مباشرة من العمليات"}
                </Typography>
                <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                  <Button
                    size="small"
                    variant="outlined"
                    color="error"
                    onClick={() => void respondBatch(batch, "REJECTED")}
                    sx={{ flex: 1, py: 0.9, fontWeight: 700, borderRadius: 2 }}
                  >
                    {many ? "رفض الكل" : "رفض"}
                  </Button>
                  <Button
                    size="small"
                    variant="contained"
                    startIcon={<CheckIcon />}
                    onClick={() => void respondBatch(batch, "ACCEPTED")}
                    sx={{ flex: 1.6, py: 0.9, fontWeight: 800, borderRadius: 2 }}
                  >
                    {many ? "قبول الكل" : "قبول الطلب"}
                  </Button>
                </Stack>
              </Box>
            </>
          );
        })()}
      </Dialog>

      {/* Courier Rejection Reason Dialog (Pending Admin/Ops Approval) */}
      <Dialog
        open={Boolean(rejectTargetOrderId) || Boolean(rejectBatchIds)}
        onClose={() => { setRejectTargetOrderId(null); setRejectBatchIds(null); }}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle fontWeight={800}>سبب رفض الطلب</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            لن يتم إلغاء الطلب تلقائياً — سيصل سبب الرفض إلى الإدارة/العمليات للموافقة عليه أولاً.
          </Typography>
          <TextField
            fullWidth
            multiline
            rows={3}
            label="اكتب سبب الاعتذار عن الطلب"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => { setRejectTargetOrderId(null); setRejectBatchIds(null); }}>إلغاء</Button>
          <Button
            variant="contained"
            color="error"
            disabled={rejectReason.trim().length < 2}
            onClick={() => {
              if (rejectBatchIds) {
                const ids = rejectBatchIds;
                void respondBatch(activeOrders.filter((o) => ids.includes(o.orderId)), "REJECTED", rejectReason);
                return;
              }
              if (!rejectTargetOrderId) return;
              void handleRespondAssignment(rejectTargetOrderId, "REJECTED", rejectReason);
            }}
          >
            إرسال طلب الرفض للإدارة
          </Button>
        </DialogActions>
      </Dialog>

      {/* Broadcast offer: compact, fits one screen without scrolling */}
      <Dialog
        open={Boolean(offer)}
        onClose={() => setOffer(null)}
        fullWidth
        maxWidth={false}
        PaperProps={{ sx: { width: "88vw", maxWidth: 380, borderRadius: 3, m: 1, overflow: "hidden" } }}
      >
        {offer && (() => {
          const info = parseOffer(offer, availableOrders.find((o) => o.orderId === offer.orderId));
          const rows: Array<{ label: string; value: string; danger?: boolean }> = [
            { label: "نوع الطلب", value: info.kind },
            { label: "المحتويات", value: info.contents, danger: info.fragile },
            ...(info.notes ? [{ label: "تعليمات العميل", value: info.notes }] : []),
            { label: "التوصيل", value: info.service },
          ];
          return (
            <>
              <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 1.5, pt: 1.25 }}>
                <Stack direction="row" alignItems="center" spacing={0.75}>
                  <BellIcon color="primary" fontSize="small" />
                  <Box>
                    <Typography sx={{ fontSize: 15, fontWeight: 900, lineHeight: 1.2 }}>طلب متاح للجميع</Typography>
                  </Box>
                </Stack>
                <IconButton size="small" onClick={() => setOffer(null)}><CloseIcon fontSize="small" /></IconButton>
              </Stack>
              <Box sx={{ px: 1.5, pb: 1.25, pt: 1 }}>
                <Stack direction="row" alignItems="center" justifyContent="space-between"
                  sx={{ bgcolor: "action.hover", borderRadius: 2, px: 1.25, py: 0.75, mb: 0.75 }}>
                  <Typography variant="body2" fontWeight={800}>{info.from}</Typography>
                  <MotorIcon color="primary" fontSize="small" />
                  <Typography variant="body2" fontWeight={800}>{info.to}</Typography>
                </Stack>
                <Stack spacing={0.5}>
                  {rows.map((r) => (
                    <Stack key={r.label} direction="row" justifyContent="space-between" alignItems="center" spacing={1}
                      sx={{ bgcolor: r.danger ? "#fdecec" : "action.hover", borderRadius: 1.5, px: 1.25, py: 0.5 }}>
                      <Typography variant="caption" color="text.secondary">{r.label}</Typography>
                      <Typography variant="body2" fontWeight={700} color={r.danger ? "error" : "text.primary"}>
                        {r.value}
                      </Typography>
                    </Stack>
                  ))}
                </Stack>
                <Stack direction="row" alignItems="center" justifyContent="space-between"
                  sx={{ mt: 1, bgcolor: "#e8f0fe", border: "1px solid #b6ccf5", borderRadius: 2, px: 1.5, py: 0.6 }}>
                  <Typography variant="body2" fontWeight={700}>أجرتك</Typography>
                  <Typography sx={{ fontSize: 22, fontWeight: 900, lineHeight: 1.1 }} color="primary">{info.fee} ₪</Typography>
                </Stack>
                {info.cod > 0 && (
                  <Typography variant="caption" display="block" align="center" fontWeight={800} color="warning.main" sx={{ mt: 0.5 }}>
                    تحصيل COD: {info.cod} ₪
                  </Typography>
                )}
                <Typography variant="caption" display="block" align="center" color="text.secondary" sx={{ mt: 0.5 }}>
                  أول من يوافق يأخذه!
                </Typography>
                <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                  <Button size="small" variant="outlined" onClick={() => setOffer(null)} sx={{ flex: 1, py: 0.9, fontWeight: 700, borderRadius: 2 }}>
                    تجاهل
                  </Button>
                  <Button
                    size="small"
                    variant="contained"
                    startIcon={<CheckIcon />}
                    onClick={() => {
                      const id = offer.orderId;
                      setOffer(null);
                      void handleAcceptOrder(id);
                    }}
                    sx={{ flex: 1.6, py: 0.9, fontWeight: 800, borderRadius: 2 }}
                  >
                    قبول الطلب
                  </Button>
                </Stack>
              </Box>
            </>
          );
        })()}
      </Dialog>

      {/* Claimed / Accepted Order Full Details Dialog */}
      <Dialog
        open={Boolean(claimedOrderDialog)}
        onClose={() => setClaimedOrderDialog(null)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle fontWeight={800}>
          تم استلام الطلب بنجاح{claimedOrderDialog ? ` — ${parcelTitle(claimedOrderDialog)}` : ""}
        </DialogTitle>
        <DialogContent>
          {claimedOrderDialog && (
            <Stack spacing={1.25} sx={{ mt: 1 }}>
              <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: "#EBF1FC", border: "1px solid #DBEAFE" }}>
                <Typography variant="body2" fontWeight={800} color="primary">
                  أجرتك: {claimedOrderDialog.driverFee} ₪
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block">
                  نوع الخدمة: {claimedOrderDialog.serviceType === "EXPRESS" ? "توصيل سريع فوري" : "توصيل قياسي"}
                </Typography>
              </Box>
              <Typography variant="body2">
                <strong>وصف الطرد:</strong> {claimedOrderDialog.parcelBrief}
              </Typography>
              <Typography variant="body2">
                <strong>الاستلام من:</strong> {claimedOrderDialog.sender.name} ({claimedOrderDialog.sender.phone}) —{" "}
                {claimedOrderDialog.sender.address?.area || "—"}
                {claimedOrderDialog.sender.address?.details ? ` · ${claimedOrderDialog.sender.address.details}` : ""}
              </Typography>
              <Typography variant="body2">
                <strong>التسليم إلى:</strong>{" "}
                {isPickupLeg(claimedOrderDialog) ? (
                  sortingPointText(claimedOrderDialog)
                ) : (
                  <>
                    {claimedOrderDialog.recipient.name} ({claimedOrderDialog.recipient.phone}) —{" "}
                    {claimedOrderDialog.recipient.address?.area || "—"}
                    {claimedOrderDialog.recipient.address?.details ? ` · ${claimedOrderDialog.recipient.address.details}` : ""}
                  </>
                )}
              </Typography>
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button variant="contained" onClick={() => setClaimedOrderDialog(null)}>
            حسناً، ابدأ التوصيل
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
