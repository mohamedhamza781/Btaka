import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  Grid2,
  InputLabel,
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  Step,
  StepLabel,
  Stepper,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import {
  AssignmentReturnOutlined as ReturnIcon,
  CallOutlined as CallIcon,
  CampaignOutlined as AdIcon,
  LocalShippingOutlined as CourierIcon,
  LocationOnOutlined as ZoneIcon,
  MapOutlined as MapIcon,
  MonitorHeartOutlined as MonitorIcon,
  NotificationsActiveOutlined as AlertIcon,
  NotificationsNoneOutlined as BellIcon,
  Refresh as RefreshIcon,
  SupportAgentOutlined as SupportIcon,
  TimelineOutlined as TimelineIcon,
} from "@mui/icons-material";
import { DashboardShell } from "../../components/DashboardShell.tsx";
import { KpiGrid, KpiStatCard } from "../../components/KpiStatCard.tsx";
import { CurrencyText, TableActionsCell } from "../../components/TablePrimitives.tsx";
import { AdBannerManager } from "../../components/AdBannerManager.tsx";
import type { AdBannerItem } from "../../components/AdBannerCarousel.tsx";
import type { StaffAuthPayload } from "../auth/LoginView.tsx";
import { useRealtimeNotifications } from "../../hooks/useRealtimeNotifications.ts";
import { useNotify } from "../../components/NotificationProvider.tsx";
import {
  PaymentReceiptBadge,
  PaymentReceiptSection,
  type OrderPaymentInfo,
} from "../../components/PaymentReceiptPreview.tsx";
import { CancelRequestsPanel } from "../../components/PendingRequests.tsx";
import { CourierRequestsPanel } from "../../components/CourierRequestsPanel.tsx";
import { OrderRatingSummary, type OrderRatingView } from "../../components/OrderRatingSummary.tsx";
import { complaintStatusLabel, governorateLabel } from "../../utils/labels.ts";
import { useEtaPrompt } from "../../components/EtaPrompt.tsx";
import { MerchantInbox } from "../../components/MerchantInbox.tsx";
import { useLiveRefresh } from "../../hooks/useLiveRefresh.ts";
import { useOlderOrders } from "../../hooks/useOlderOrders.ts";
import { LoadOlderButton } from "../../components/LoadOlderButton.tsx";

interface TimelineEntry {
  status: string;
  note?: string | null;
  occurredAt: string;
}

interface MonitorOrder {
  etaMinutes?: number | null;
  orderId: string;
  trackingNumber: string;
  orderType: "B2C" | "B2B";
  merchantName: string | null;
  readinessStatus: string | null;
  senderName: string;
  senderPhone: string;
  senderAddress?: { area?: string; governorate?: string; details?: string };
  parcelBrief?: string;
  serviceType?: string;
  quote?: { feeAmount: number; currency: string };
  payment?: OrderPaymentInfo | null;
  status: string;
  opsStatus?: "PENDING" | "APPROVED" | "REJECTED";
  opsNote?: string | null;
  courierAccept?: "NONE" | "PENDING" | "ACCEPTED" | "REJECTED";
  failureReason?: string | null;
  courierId?: string | null;
  assignedCourierName: string | null;
  assignedCourierPhone?: string | null;
  createdAt?: string;
  timeline?: TimelineEntry[];
  rating?: OrderRatingView | null;
  recipient?: {
    name: string;
    phone: string;
    address?: { area?: string; governorate?: string; details?: string };
  };
}

interface MonitorCourier {
  courierId: string;
  name: string;
  phone: string;
  zone: string;
  vehicleType: string;
  maxWeightKg: number;
  isActive?: boolean;
  isAvailable: boolean;
  activeTaskCount?: number;
  shiftStart?: string;
  shiftEnd?: string;
}

function translateTimelineStatus(status: string): string {
  const map: Record<string, string> = {
    CREATED: "تم إنشاء الطلب",
    AWAITING_COURIER_ASSIGNMENT: "بانتظار تعيين المندوب",
    COURIER_ASSIGNED: "تم تعيين المندوب",
    PARCEL_PICKED_UP: "تم استلام الطرد من المُرسِل",
    PICKED_UP: "تم استلام الطرد من المُرسِل",
    OUT_FOR_DELIVERY: "في الطريق للتسليم",
    DELIVERED: "تم التسليم بنجاح",
    DELIVERY_FAILED: "تعذر التسليم",
    RETURNED_TO_SENDER: "مرتجع للمُرسِل",
    CANCELLED: "تم إلغاء الطلب",
  };
  return map[status] ?? status;
}

function translateTimelineNote(note?: string | null): string | null {
  if (!note) return null;
  if (note === "Ops approved parcel order") return "تمت الموافقة على الطلب من العمليات";
  if (note === "Cancelled by customer") return "تم إلغاء الطلب من قِبل العميل";
  if (note.startsWith("Assigned to ") && note.includes("awaiting driver acceptance")) {
    const driverName = note.replace("Assigned to ", "").split(" — ")[0];
    return `تم إسناد الطلب إلى ${driverName} — بانتظار قبول السائق`;
  }
  return note;
}

function getOpsDeliveryProgress(ord: MonitorOrder): {
  step: number;
  total: number;
  percent: number;
  label: string;
  color: "primary" | "success" | "warning" | "error";
} {
  if (ord.opsStatus === "REJECTED" || ord.status === "CANCELLED") {
    return { step: 1, total: 7, percent: 100, label: "مرفوض / ملغي", color: "error" };
  }
  if (ord.status === "DELIVERY_FAILED" || ord.status === "RETURNED_TO_SENDER") {
    return { step: 6, total: 7, percent: 85, label: "تعذر التسليم / مرتجع", color: "error" };
  }
  if (ord.status === "DELIVERED") {
    return { step: 7, total: 7, percent: 100, label: "7/7 تم التسليم", color: "success" };
  }
  if (ord.status === "OUT_FOR_DELIVERY") {
    return { step: 6, total: 7, percent: 85, label: "6/7 في الطريق للتسليم", color: "primary" };
  }
  if (ord.status === "PARCEL_PICKED_UP" || ord.status === "PICKED_UP") {
    return { step: 5, total: 7, percent: 71, label: "5/7 تم الاستلام من المرسل", color: "primary" };
  }
  if (ord.courierAccept === "ACCEPTED") {
    return { step: 4, total: 7, percent: 57, label: "4/7 قبل السائق المهمة", color: "primary" };
  }
  if (ord.courierAccept === "PENDING" || (ord.assignedCourierName && ord.courierAccept !== "REJECTED")) {
    return { step: 3, total: 7, percent: 42, label: "3/7 بانتظار قبول السائق", color: "warning" };
  }
  if (ord.opsStatus === "APPROVED") {
    return { step: 2, total: 7, percent: 28, label: "2/7 موافقة العمليات", color: "primary" };
  }
  return { step: 1, total: 7, percent: 14, label: "1/7 طلب جديد", color: "warning" };
}

interface MonitorComplaint {
  complaintId: string;
  customerId: string;
  customerName?: string;
  customerPhone?: string | null;
  orderId: string | null;
  trackingNumber?: string | null;
  message: string;
  status: string;
}

interface OpsMonitorViewProps {
  staff?: StaffAuthPayload | null;
}

/** Stages staff may record for a courier without a connection, in order. */
function nextStages(status: string): string[] {
  const flow = ["COURIER_ASSIGNED", "PARCEL_PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"];
  const current = flow.indexOf(status);
  if (current < 0 || status === "DELIVERED") return [];
  return [...flow.slice(current + 1), "DELIVERY_FAILED"];
}

const VEHICLE_LABELS: Record<string, string> = {
  BICYCLE: "دراجة",
  CAR: "سيارة",
  VAN: "فان",
  PICKUP_TRUCK: "بيك أب",
};

const PERMISSION_LABELS: Record<string, string> = {
  "dispatch:assign": "توكيل المناديب",
  "orders:monitor": "متابعة طلبات العملاء والمتاجر",
  "support:manage": "إدارة الشكاوى",
  "pricing:edit": "تعديل التسعير",
  "refund:approve": "اعتماد الاستردادات",
  "audit:view": "عرض سجل التدقيق",
  "rbac:manage": "إدارة الحسابات والصلاحيات",
};

const ZONE_COORDS: Array<{ name: string; x: number; y: number }> = [
  { name: "شمال غزة", x: 315, y: 46 },
  { name: "غزة", x: 255, y: 82 },
  { name: "الوسطى", x: 185, y: 122 },
  { name: "خان يونس", x: 118, y: 160 },
  { name: "رفح", x: 58, y: 196 },
];

function getDriverStatus(c: MonitorCourier): {
  label: string;
  color: "success" | "warning" | "default";
  pinColor: string;
} {
  if (c.isActive === false) {
    return { label: "غير متصل", color: "default", pinColor: "#64748B" };
  }
  if (!c.isAvailable || (c.activeTaskCount ?? 0) > 0) {
    return { label: "مشغول", color: "warning", pinColor: "#D97706" };
  }
  return { label: "متاح", color: "success", pinColor: "#1241B0" };
}

export function OpsMonitorView({ staff }: OpsMonitorViewProps) {
  const [tab, setTab] = useState<
    "pipeline" | "map" | "alerts" | "returns" | "zones" | "ads" | "complaints" | "merchants" | "couriers"
  >("pipeline");
  const [recentOrders, setOrders] = useState<MonitorOrder[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [deliveredTotal, setDeliveredTotal] = useState<number | null>(null);
  const older = useOlderOrders(recentOrders, olderCursor);
  const orders = older.orders;
  const [couriers, setCouriers] = useState<MonitorCourier[]>([]);
  const [complaints, setComplaints] = useState<MonitorComplaint[]>([]);
  const [ads, setAds] = useState<AdBannerItem[]>([]);
  const [serviceZones, setServiceZones] = useState<
    Array<{ id: string; name: string; governorate: string; isActive: boolean }>
  >([]);
  const [zonePricingRules, setZonePricingRules] = useState<
    Array<{ id: string; fromZone: string; toZone: string; fixedFee: number; expressFee?: number | null }>
  >([]);
  const [newZoneName, setNewZoneName] = useState("");
  const [newZoneGov, setNewZoneGov] = useState("GAZA");
  const [priceFromZone, setPriceFromZone] = useState("");
  const [, setPriceToZone] = useState("");
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<"ALL" | "B2C" | "B2B">("ALL");
  const [selectedCourierByOrder, setSelectedCourierByOrder] = useState<Record<string, string>>({});
  const [driverFeeByOrder, setDriverFeeByOrder] = useState<Record<string, string>>({});
  const [selectedMapDriver, setSelectedMapDriver] = useState<MonitorCourier | null>(null);

  const [timelineOrder, setTimelineOrder] = useState<MonitorOrder | null>(null);
  const [issueOrder, setIssueOrder] = useState<MonitorOrder | null>(null);
  const [issueDetails, setIssueDetails] = useState("");
  const [rejectOrder, setRejectOrder] = useState<MonitorOrder | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [stageOrder, setStageOrder] = useState<MonitorOrder | null>(null);
  const [stage, setStage] = useState("");
  const [stageNote, setStageNote] = useState("");

  const { showDialog, showToast } = useNotify();
  const [replyByComplaint, setReplyByComplaint] = useState<Record<string, string>>({});
  const [acceptingOrders, setAcceptingOrders] = useState(true);
  const [currentlyAccepting, setCurrentlyAccepting] = useState(true);
  const [blackoutEnabled, setBlackoutEnabled] = useState(false);
  const [blackoutStart, setBlackoutStart] = useState("22:00");
  const [blackoutEnd, setBlackoutEnd] = useState("08:00");
  const [pauseMessageAr, setPauseMessageAr] = useState("تم إيقاف استقبال الطلبات مؤقتاً للصيانة");

  const permissions = staff?.permissions ?? ["dispatch:assign", "orders:monitor", "support:manage"];
  const canAssign = permissions.includes("dispatch:assign");
  const canSupport = permissions.includes("support:manage");

  async function saveOpsIntakeSchedule(nextAccepting = acceptingOrders) {
    const res = await fetch("/api/admin/intake", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        acceptingOrders: nextAccepting,
        pauseMessageAr,
        blackoutEnabled,
        blackoutStart,
        blackoutEnd,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast("تم تحديث جدول استقبال الطلبات بنجاح", "success");
      await loadData();
    } else {
      showDialog({
        kind: "error",
        title: "تعذر حفظ الإعدادات",
        message: data.messageAr ?? "يرجى التحقق من صيغة الوقت.",
      });
    }
  }

  async function loadData(silent = false) {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/admin/overview");
      const data = await res.json();
      if (data.ok) {
        setOrders(data.orders ?? []);
        setOlderCursor(data.olderOrdersCursor ?? null);
        setDeliveredTotal(data.kpis?.deliveredCount ?? null);
        setCouriers(data.couriers ?? []);
        setComplaints(data.complaints ?? []);
        setAds(data.ads ?? []);
        setServiceZones(data.serviceZones ?? []);
        setZonePricingRules(data.zonePricingRules ?? []);
        if (typeof data.acceptingOrders === "boolean") setAcceptingOrders(data.acceptingOrders);
        if (typeof data.currentlyAcceptingOrders === "boolean") {
          setCurrentlyAccepting(data.currentlyAcceptingOrders);
        }
        if (typeof data.blackoutEnabled === "boolean") setBlackoutEnabled(data.blackoutEnabled);
        if (typeof data.blackoutStart === "string") setBlackoutStart(data.blackoutStart);
        if (typeof data.blackoutEnd === "string") setBlackoutEnd(data.blackoutEnd);
        if (typeof data.pauseMessageAr === "string") setPauseMessageAr(data.pauseMessageAr);
        if (!priceFromZone && data.serviceZones?.length) {
          setPriceFromZone(data.serviceZones[0].name);
          setPriceToZone(data.serviceZones[1]?.name ?? data.serviceZones[0].name);
        }
      }
    } catch {
      showDialog({
        kind: "error",
        title: "تعذر تحميل البيانات",
        message: "حدث خطأ أثناء تحميل بيانات سير العمليات، يرجى المحاولة مجدداً.",
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  useLiveRefresh(() => void loadData(true));

  const { permission: pushPermission, requestPushPermission } = useRealtimeNotifications(
    "ops",
    staff?.userId ?? "ops-monitor",
    (ev) => {
      showToast(`${ev.titleAr}: ${ev.bodyAr}`, "info");
      void loadData();
    },
  );

  const eta = useEtaPrompt();

  async function handleAssign(orderId: string, isReassign = false) {
    const courierId = selectedCourierByOrder[orderId] || couriers[0]?.courierId;
    if (!courierId) {
      showDialog({
        kind: "warning",
        title: "اختيار المندوب مطلوب",
        message: "يرجى اختيار مندوب متاح أولاً قبل إسناد الطرد.",
      });
      return;
    }
    const rawFee = driverFeeByOrder[orderId];
    const parsedFee = rawFee !== undefined && rawFee.trim() !== "" ? Number(rawFee) : undefined;
    const known = orders.find((o) => o.orderId === orderId)?.etaMinutes;
    const etaMinutes = known ? undefined : await eta.ask();
    if (!known && etaMinutes === null) return;
    const res = await fetch("/api/admin/dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderId,
        courierId,
        actorId: staff?.userId,
        ...(etaMinutes ? { etaMinutes } : {}),
        ...(parsedFee !== undefined && Number.isFinite(parsedFee) ? { driverFee: parsedFee } : {}),
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      showDialog({
        kind: "error",
        title: "تعذر إسناد الطرد",
        message: data.messageAr ?? "ليست لديك صلاحية توكيل المناديب.",
      });
      return;
    }
    const targetOrder = orders.find((o) => o.orderId === orderId);
    showDialog({
      kind: "success",
      title: isReassign ? "تمت إعادة إسناد الطرد" : "تم إسناد الطرد للسائق",
      message: isReassign
        ? "تمت إعادة إسناد الطرد لسائق بديل وتوثيق العملية في سجل العمليات."
        : "تم إسناد الطرد للسائق وإرسال إشعار القبول إليه.",
      referenceLabel: "رقم التتبع",
      referenceValue: targetOrder?.trackingNumber,
      primaryActionLabel: targetOrder ? "عرض تفاصيل الطلب" : undefined,
      onPrimaryAction: targetOrder ? () => setTimelineOrder(targetOrder) : undefined,
    });
    await loadData();
  }

  async function handleOpsDecision(
    orderId: string,
    decision: "APPROVED" | "REJECTED",
    note?: string,
  ) {
    const known = orders.find((o) => o.orderId === orderId)?.etaMinutes;
    const etaMinutes = decision === "APPROVED" && !known ? await eta.ask() : undefined;
    if (decision === "APPROVED" && !known && etaMinutes === null) return;
    const res = await fetch(
      `/api/admin/orders/${encodeURIComponent(orderId)}/ops-decision`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note, ...(etaMinutes ? { etaMinutes } : {}) }),
      },
    );
    const data = await res.json();
    if (data.ok) {
      setRejectOrder(null);
      setRejectNote("");
      const targetOrder = orders.find((o) => o.orderId === orderId);
      showDialog({
        kind: decision === "APPROVED" ? "success" : "warning",
        title: decision === "APPROVED" ? "تمت الموافقة على الطلب" : "تم رفض الطلب",
        message: data.messageAr,
        referenceLabel: "رقم التتبع",
        referenceValue: targetOrder?.trackingNumber,
        primaryActionLabel: targetOrder ? "عرض تفاصيل الطلب" : undefined,
        onPrimaryAction: targetOrder ? () => setTimelineOrder(targetOrder) : undefined,
      });
      await loadData();
    } else {
      showDialog({
        kind: "error",
        title: "تعذر تنفيذ القرار",
        message: data.messageAr ?? "تعذر تنفيذ الإجراء على الطلب.",
      });
    }
  }

  const [retryCourier, setRetryCourier] = useState<"SAME" | "RELEASE">("SAME");

  async function handleResolveIssue() {
    if (!issueOrder || !issueDetails.trim()) return;
    const res = await fetch(`/api/admin/orders/${encodeURIComponent(issueOrder.orderId)}/resolve-issue`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ details: issueDetails.trim(), retryOrder: true, courier: retryCourier }),
    });
    const data = await res.json();
    if (data.ok) {
      const tn = issueOrder.trackingNumber;
      setIssueOrder(null);
      setIssueDetails("");
      showDialog({
        kind: "success",
        title: "تمت معالجة المشكلة",
        message: data.messageAr,
        referenceLabel: "رقم التتبع",
        referenceValue: tn,
      });
      await loadData();
    }
  }

  async function handleSetStage() {
    if (!stageOrder || !stage) return;
    const res = await fetch(`/api/admin/orders/${encodeURIComponent(stageOrder.orderId)}/stage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage, note: stageNote.trim() || undefined }),
    });
    const data = await res.json();
    if (data.ok) setStageOrder(null);
    showDialog({
      kind: data.ok ? "success" : "error",
      title: data.ok ? "تم تحديث المرحلة" : "تعذر تحديث المرحلة",
      message: data.messageAr ?? "تعذر تنفيذ الإجراء على الطلب.",
      referenceLabel: "رقم التتبع",
      referenceValue: stageOrder.trackingNumber,
    });
    await loadData(true);
  }

  async function handleReturnToSender(orderId: string) {
    const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/return-to-sender`, {
      method: "POST",
    });
    const data = await res.json();
    if (data.ok) {
      showDialog({
        kind: "info",
        title: "تحديث حالة المرتجع",
        message: data.messageAr,
      });
      await loadData();
    }
  }

  async function handleReplyComplaint(complaintId: string) {
    const replyMessage = (replyByComplaint[complaintId] ?? "").trim();
    if (!replyMessage) return;
    const res = await fetch(`/api/admin/complaints/${encodeURIComponent(complaintId)}/reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nextStatus: "IN_PROGRESS", replyMessage }),
    });
    const data = await res.json();
    if (data.ok) {
      setReplyByComplaint((p) => ({ ...p, [complaintId]: "" }));
      showDialog({
        kind: "success",
        title: "تم إرسال الرد",
        message: "تم إرسال رد العمليات على الشكوى وتحديث حالتها.",
      });
      await loadData();
    }
  }

  const filteredOrders = orders.filter((o) =>
    typeFilter === "ALL" ? true : o.orderType === typeFilter,
  );

  const awaitingCount = orders.filter(
    (o) => o.status === "CREATED" || o.status === "AWAITING_COURIER_ASSIGNMENT",
  ).length;
  const activeDeliveryCount = orders.filter(
    (o) =>
      o.status === "COURIER_ASSIGNED" ||
      o.status === "PARCEL_PICKED_UP" ||
      o.status === "OUT_FOR_DELIVERY",
  ).length;
  const deliveredCount = deliveredTotal ?? orders.filter((o) => o.status === "DELIVERED").length;
  const returnOrders = orders.filter((o) => o.status === "DELIVERY_FAILED");

  const delayedOrders = orders.filter((o) => {
    if (o.status === "DELIVERED" || o.status === "CANCELLED") return false;
    if (!o.createdAt) return false;
    return Date.now() - new Date(o.createdAt).getTime() > 30 * 60_000;
  });

  return (
    <DashboardShell
      portalTitle="العمليات والمتابعة"
      pageTitle="لوحة العمليات والمتابعة (Dispatch)"
      pageSubtitle="مراقبة الخريطة الحية، الإسناد وإعادة الإسناد، معالجة التأخير والمرتجعات"
      navItems={[
        { id: "pipeline", label: "الإسناد وسير العمليات", icon: <MonitorIcon fontSize="small" /> },
        { id: "map", label: "الخريطة الحية للسائقين", icon: <MapIcon fontSize="small" /> },
        { id: "alerts", label: `تنبيهات التأخير والعناوين (${delayedOrders.length + returnOrders.length})`, icon: <AlertIcon fontSize="small" /> },
        { id: "returns", label: `الطرود المرتجعة (${returnOrders.length})`, icon: <ReturnIcon fontSize="small" /> },
        { id: "zones", label: "المناطق المتاحة للتوصيل", icon: <ZoneIcon fontSize="small" /> },
        { id: "ads", label: "إعلانات التطبيق (WebP)", icon: <AdIcon fontSize="small" /> },
        { id: "complaints", label: "الشكاوى والتواصل", icon: <SupportIcon fontSize="small" /> },
        { id: "merchants", label: "رسائل المتاجر", icon: <SupportIcon fontSize="small" /> },
        { id: "couriers", label: "بلاغات المناديب", icon: <CourierIcon fontSize="small" /> },
      ]}
      activeNavId={tab}
      onSelectNav={(id) =>
        setTab(id as "pipeline" | "map" | "alerts" | "returns" | "zones" | "ads" | "complaints" | "merchants" | "couriers")
      }
      userTitle={staff?.displayName || "موظف العمليات والمتابعة"}
      userSubtitle={staff?.roleName || "OperationsMonitor"}
      logoutHref="/login/ops"
      headerAction={
        <Stack direction="row" spacing={1} alignItems="center">
          <Button
            variant={pushPermission === "granted" ? "contained" : "outlined"}
            color={pushPermission === "granted" ? "success" : "primary"}
            size="small"
            startIcon={<BellIcon />}
            onClick={() => void requestPushPermission()}
            sx={{ borderRadius: 999, px: 2, fontWeight: 700 }}
          >
            {pushPermission === "granted" ? "الإشعارات مفعّلة" : "تفعيل الإشعارات"}
          </Button>
          <Button
            variant="outlined"
            size="small"
            startIcon={<RefreshIcon />}
            onClick={() => void loadData()}
            sx={{ borderRadius: 999, px: 2, fontWeight: 700 }}
          >
            تحديث العمليات
          </Button>
        </Stack>
      }
    >
      {loading && <LinearProgress sx={{ mb: 2.5, borderRadius: 1 }} />}

      {/* Granted Permissions Bar */}
      <Card sx={{ borderRadius: 2, mb: 3 }}>
        <CardContent sx={{ py: 1.5, px: 2.5 }}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
            <Typography variant="body2" fontWeight={700} color="text.secondary">
              الصلاحيات الممنوحة:
            </Typography>
            {permissions.map((perm) => (
              <Chip
                key={perm}
                label={PERMISSION_LABELS[perm] ?? perm}
                size="small"
                color="primary"
                variant="outlined"
              />
            ))}
          </Stack>
        </CardContent>
      </Card>

      {/* TAB 1: PIPELINE & DISPATCH / REASSIGN */}
      {tab === "pipeline" && (
        <Stack spacing={3}>
          <CancelRequestsPanel />
          <Card sx={{ borderRadius: 2 }}>
            <CardContent sx={{ p: 2.5 }}>
              <Stack
                direction={{ xs: "column", md: "row" }}
                spacing={2}
                alignItems={{ md: "center" }}
                justifyContent="space-between"
              >
                <Box>
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                    <Typography variant="subtitle1" fontWeight={700}>
                      أوقات استقبال الطلبات من المتاجر والزبائن
                    </Typography>
                    <Chip
                      size="small"
                      label={currentlyAccepting ? "يستقبل الطلبات الآن" : "متوقف عن استقبال الطلبات"}
                      color={currentlyAccepting ? "success" : "error"}
                    />
                  </Stack>
                  <Typography variant="caption" color="text.secondary">
                    حدد فترة يومية يتوقف فيها استقبال الطلبات تلقائياً أو أوقف الاستقبال يدوياً.
                  </Typography>
                </Box>
                <Stack direction={{ xs: "column", sm: "row" }} spacing={1.25} alignItems="center">
                  <FormControlLabel
                    control={
                      <Switch
                        size="small"
                        checked={blackoutEnabled}
                        onChange={(e) => setBlackoutEnabled(e.target.checked)}
                      />
                    }
                    label="تفعيل وقت الإيقاف"
                  />
                  <TextField
                    size="small"
                    type="time"
                    label="من"
                    value={blackoutStart}
                    onChange={(e) => setBlackoutStart(e.target.value)}
                    InputLabelProps={{ shrink: true }}
                    sx={{ width: 125 }}
                  />
                  <TextField
                    size="small"
                    type="time"
                    label="إلى"
                    value={blackoutEnd}
                    onChange={(e) => setBlackoutEnd(e.target.value)}
                    InputLabelProps={{ shrink: true }}
                    sx={{ width: 125 }}
                  />
                  <Button variant="contained" size="small" onClick={() => void saveOpsIntakeSchedule()}>
                    حفظ الوقت
                  </Button>
                  <Button
                    variant="outlined"
                    size="small"
                    color={acceptingOrders ? "warning" : "success"}
                    onClick={() => void saveOpsIntakeSchedule(!acceptingOrders)}
                  >
                    {acceptingOrders ? "إيقاف يدوي" : "فتح يدوي"}
                  </Button>
                </Stack>
              </Stack>
            </CardContent>
          </Card>

          <KpiGrid columns={{ xs: 2, md: 4 }}>
            <KpiStatCard
              title="بانتظار الإسناد"
              value={awaitingCount}
              valueColor="warning.main"
              icon={<AlertIcon color="warning" />}
            />
            <KpiStatCard
              title="قيد التوصيل"
              value={activeDeliveryCount}
              valueColor="primary.main"
              icon={<CourierIcon color="primary" />}
            />
            <KpiStatCard
              title="تم التسليم"
              value={deliveredCount}
              valueColor="success.main"
              icon={<MonitorIcon color="success" />}
            />
            <KpiStatCard
              title="مرتجع / تعذر"
              value={returnOrders.length}
              valueColor="error.main"
              icon={<ReturnIcon color="error" />}
            />
          </KpiGrid>

          <Grid2 container spacing={3}>
            <Grid2 size={{ xs: 12 }}>
              <Card sx={{ borderRadius: 2 }}>
                <CardContent sx={{ p: 3 }}>
                  <Stack
                    direction={{ xs: "column", sm: "row" }}
                    justifyContent="space-between"
                    alignItems={{ sm: "center" }}
                    spacing={1.5}
                    sx={{ mb: 2 }}
                  >
                    <Box>
                      <Typography variant="h6" fontWeight={700}>
                        إسناد وإعادة إسناد الطرود
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        إسناد الطرود الجديدة أو إعادة إسنادها عند التأخير والاعتذار، مع مراجعة السجل الزمني
                      </Typography>
                    </Box>
                    <Stack direction="row" spacing={1}>
                      {[
                        { id: "ALL" as const, label: "الكل" },
                        { id: "B2C" as const, label: "العملاء" },
                        { id: "B2B" as const, label: "المتاجر" },
                      ].map((f) => (
                        <Chip
                          key={f.id}
                          label={f.label}
                          size="small"
                          onClick={() => setTypeFilter(f.id)}
                          color={typeFilter === f.id ? "primary" : "default"}
                          variant={typeFilter === f.id ? "filled" : "outlined"}
                        />
                      ))}
                    </Stack>
                  </Stack>

                  {!canAssign && (
                    <Alert severity="warning" sx={{ mb: 2, borderRadius: 2 }}>
                      ليس لديك صلاحية توكيل المناديب (`dispatch:assign`) — وضع العرض فقط.
                    </Alert>
                  )}

                  <TableContainer>
                    <Table sx={{ width: "100%", tableLayout: "auto" }}>
                      <colgroup>
                        <col style={{ width: "12%" }} />
                        <col style={{ width: "21%" }} />
                        <col style={{ width: "21%" }} />
                        <col style={{ width: "13%" }} />
                        <col style={{ width: "24%" }} />
                        <col style={{ width: "9%" }} />
                      </colgroup>
                      <TableHead>
                        <TableRow>
                          <TableCell>رقم التتبع</TableCell>
                          <TableCell>النوع / المرسل</TableCell>
                          <TableCell>مراجعة العمليات والسائق</TableCell>
                          <TableCell>السائق الحالي</TableCell>
                          <TableCell>الإجراء (موافقة / إسناد)</TableCell>
                          <TableCell align="left">التفاصيل</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {filteredOrders.map((ord) => {
                          const isReassign = Boolean(ord.assignedCourierName);
                          const opsState = ord.opsStatus ?? "PENDING";
                          const drvState = ord.courierAccept ?? "NONE";
                          const sortedCouriers = [...couriers].sort((a, b) => {
                            const aFree = a.isActive !== false && a.isAvailable && (a.activeTaskCount ?? 0) === 0 ? 0 : 1;
                            const bFree = b.isActive !== false && b.isAvailable && (b.activeTaskCount ?? 0) === 0 ? 0 : 1;
                            return aFree - bFree;
                          });
                          return (
                            <TableRow key={ord.orderId} hover>
                              <TableCell sx={{ fontWeight: 700 }}>{ord.trackingNumber}</TableCell>
                              <TableCell>
                                <Stack direction="row" alignItems="center" spacing={0.75}>
                                  <Chip
                                    label={ord.orderType === "B2B" ? "متجر" : "عميل"}
                                    size="small"
                                  />
                                  <Typography variant="caption" fontWeight={600}>
                                    {ord.merchantName || ord.senderName}
                                  </Typography>
                                </Stack>
                                {ord.parcelBrief && (
                                  <Typography variant="caption" color="text.secondary" display="block" noWrap sx={{ maxWidth: 210 }}>
                                    {ord.parcelBrief}
                                  </Typography>
                                )}
                                {(ord.senderAddress?.area || ord.recipient?.address?.area) && (
                                  <Typography variant="caption" color="text.secondary" display="block">
                                    {ord.senderAddress?.area || "—"} ← {ord.recipient?.address?.area || "—"}
                                  </Typography>
                                )}
                                {ord.quote && (
                                  <Typography variant="caption" color="primary" display="block" fontWeight={700}>
                                    {ord.quote.feeAmount} ₪
                                  </Typography>
                                )}
                                <Box sx={{ mt: 0.5 }}>
                                  <PaymentReceiptBadge
                                    payment={ord.payment}
                                    onInspect={() => setTimelineOrder(ord)}
                                  />
                                </Box>
                              </TableCell>
                              <TableCell>
                                {(() => {
                                  const prog = getOpsDeliveryProgress(ord);
                                  return (
                                    <Stack spacing={0.5} alignItems="flex-start">
                                      <Box sx={{ width: "100%" }}>
                                        <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.25 }}>
                                          <Typography variant="caption" fontWeight={700} color={`${prog.color}.main`}>
                                            {prog.label}
                                          </Typography>
                                          <Typography variant="caption" color="text.secondary">
                                            {prog.percent}%
                                          </Typography>
                                        </Stack>
                                        <LinearProgress
                                          variant="determinate"
                                          value={prog.percent}
                                          color={prog.color}
                                          sx={{ height: 6, borderRadius: 999 }}
                                        />
                                      </Box>
                                      {opsState === "PENDING" && (
                                        <Chip label="بانتظار موافقة العمليات" size="small" color="warning" />
                                      )}
                                      {opsState === "APPROVED" && drvState === "NONE" && (
                                        <Chip label="تمت الموافقة" size="small" color="primary" />
                                      )}
                                      {opsState === "REJECTED" && (
                                        <Chip label="مرفوض من العمليات" size="small" color="error" />
                                      )}
                                      {drvState === "PENDING" && (
                                        <Chip label="بانتظار قبول السائق" size="small" color="warning" />
                                      )}
                                      {drvState === "ACCEPTED" && (
                                        <Chip label="قبل السائق" size="small" color="success" />
                                      )}
                                      {drvState === "REJECTED" && !ord.assignedCourierName && (
                                        <Chip label="رفض السائق — اختر بديلاً" size="small" color="error" />
                                      )}
                                    </Stack>
                                  );
                                })()}
                              </TableCell>
                              <TableCell>
                                {ord.assignedCourierName || (
                                  <Typography variant="caption" color="text.secondary">
                                    بانتظار الإسناد
                                  </Typography>
                                )}
                              </TableCell>
                              <TableCell>
                                {opsState === "PENDING" && ord.status !== "CANCELLED" ? (
                                  <Stack direction="row" spacing={1}>
                                    <Button
                                      size="small"
                                      variant="contained"
                                      color="primary"
                                      onClick={() => void handleOpsDecision(ord.orderId, "APPROVED")}
                                    >
                                      موافقة
                                    </Button>
                                    <Button
                                      size="small"
                                      variant="outlined"
                                      color="error"
                                      onClick={() => {
                                        setRejectOrder(ord);
                                        setRejectNote("");
                                      }}
                                    >
                                      رفض
                                    </Button>
                                  </Stack>
                                ) : opsState !== "REJECTED" && ord.status !== "DELIVERED" && ord.status !== "CANCELLED" ? (
                                  <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
                                    <FormControl size="small" sx={{ minWidth: 115 }}>
                                      <InputLabel>السائق المتاح</InputLabel>
                                      <Select
                                        label="السائق المتاح"
                                        disabled={!canAssign}
                                        value={
                                          selectedCourierByOrder[ord.orderId] ??
                                          sortedCouriers[0]?.courierId ??
                                          ""
                                        }
                                        onChange={(e) =>
                                          setSelectedCourierByOrder((prev) => ({
                                            ...prev,
                                            [ord.orderId]: e.target.value,
                                          }))
                                        }
                                      >
                                        {sortedCouriers.map((c) => {
                                          const st = getDriverStatus(c);
                                          return (
                                            <MenuItem key={c.courierId} value={c.courierId}>
                                              {c.name} ({c.zone} · {st.label})
                                            </MenuItem>
                                          );
                                        })}
                                      </Select>
                                    </FormControl>
                                    <TextField
                                      size="small"
                                      type="number"
                                      label="الأجرة (₪)"
                                      disabled={!canAssign}
                                      placeholder={String(Math.round((ord.quote?.feeAmount ?? 20) * 0.75))}
                                      value={driverFeeByOrder[ord.orderId] ?? ""}
                                      onChange={(e) =>
                                        setDriverFeeByOrder((prev) => ({
                                          ...prev,
                                          [ord.orderId]: e.target.value,
                                        }))
                                      }
                                      sx={{ width: 92 }}
                                    />
                                    <Button
                                      size="small"
                                      variant={isReassign ? "outlined" : "contained"}
                                      disabled={!canAssign}
                                      onClick={() => void handleAssign(ord.orderId, isReassign)}
                                    >
                                      {isReassign ? "إعادة إسناد" : "توكيل"}
                                    </Button>
                                  </Stack>
                                ) : ord.status === "DELIVERED" ? (
                                  <OrderRatingSummary rating={ord.rating} />
                                ) : (
                                  "—"
                                )}
                              </TableCell>
                              <TableActionsCell align="left">
                                {canAssign && nextStages(ord.status).length > 0 && (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    onClick={() => {
                                      setStageOrder(ord);
                                      setStage("");
                                      setStageNote("");
                                    }}
                                  >
                                    المرحلة
                                  </Button>
                                )}
                                <Button
                                  size="small"
                                  startIcon={<TimelineIcon />}
                                  onClick={() => setTimelineOrder(ord)}
                                >
                                  عرض
                                </Button>
                              </TableActionsCell>
                            </TableRow>
                          );
                        })}
                        {filteredOrders.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={6} align="center" sx={{ py: 4, color: "text.secondary" }}>
                              لا توجد طلبات حالياً.
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                  <LoadOlderButton {...older} />
                </CardContent>
              </Card>
            </Grid2>

            {/* Courier Status Guide */}
            <Grid2 size={{ xs: 12 }}>
              <Card sx={{ borderRadius: 2 }}>
                <CardContent sx={{ p: 3 }}>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
                    <CourierIcon color="primary" />
                    <Typography variant="h6" fontWeight={700}>
                      حالة السائقين الميدانية
                    </Typography>
                  </Stack>
                  <Grid2 container spacing={2}>
                    {couriers.map((c) => {
                      const st = getDriverStatus(c);
                      return (
                        <Grid2 key={c.courierId} size={{ xs: 12, sm: 6, md: 4 }}>
                          <Box
                            sx={{ border: "1px solid #E2E8F0", borderRadius: 2, p: 1.75, height: "100%" }}
                          >
                            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.5 }}>
                              <Typography fontWeight={700}>{c.name}</Typography>
                              <Chip size="small" label={st.label} color={st.color} />
                            </Stack>
                            <Typography variant="caption" color="text.secondary" display="block">
                              النطاق: <strong>{c.zone}</strong> · المركبة:{" "}
                              <strong>{VEHICLE_LABELS[c.vehicleType] ?? c.vehicleType}</strong>
                            </Typography>
                            <Typography variant="caption" color="text.secondary" display="block">
                              المهام الحالية: {c.activeTaskCount ?? 0} · الجوال: {c.phone}
                            </Typography>
                            <Typography variant="caption" color="primary" fontWeight={700} display="block">
                              وقت الدوام (الشفت): {c.shiftStart ?? "08:00"} – {c.shiftEnd ?? "16:00"}
                            </Typography>
                          </Box>
                        </Grid2>
                      );
                    })}
                  </Grid2>
                </CardContent>
              </Card>
            </Grid2>
          </Grid2>
        </Stack>
      )}

      {/* TAB 2: LIVE DRIVER MAP */}
      {tab === "map" && (
        <Grid2 container spacing={3}>
          <Grid2 size={{ xs: 12, lg: 8 }}>
            <Card sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 3 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                  <Box>
                    <Typography variant="h6" fontWeight={700}>
                      الخريطة الحية لمواقع وحالات السائقين — قطاع غزة
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      اضغط على أي سائق لعرض موقعه، مركبته، والتواصل المباشر
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={1}>
                    <Chip size="small" label="متاح" color="success" />
                    <Chip size="small" label="مشغول" color="warning" />
                    <Chip size="small" label="غير متصل" />
                  </Stack>
                </Stack>

                <Box
                  sx={{
                    bgcolor: "#F8FAFC",
                    border: "1px solid #E2E8F0",
                    borderRadius: 2,
                    p: 2,
                  }}
                >
                  <svg viewBox="0 0 380 240" width="100%" style={{ maxHeight: 340, display: "block" }}>
                    {/* Gaza Strip Corridor Outline */}
                    <path
                      d="M340 24 L360 54 L270 112 L195 154 L132 192 L78 224 L32 204 L95 144 L165 102 L245 58 Z"
                      fill="#EEF3FB"
                      stroke="#CBD5E1"
                      strokeWidth="2"
                    />
                    {ZONE_COORDS.map((z) => (
                      <g key={z.name}>
                        <circle cx={z.x} cy={z.y} r="18" fill="#FFFFFF" stroke="#94A3B8" strokeDasharray="3 3" />
                        <text x={z.x} y={z.y + 30} textAnchor="middle" fontSize="10" fill="#334155" fontWeight="bold">
                          {z.name}
                        </text>
                      </g>
                    ))}
                    {couriers.map((c, idx) => {
                      const z =
                        ZONE_COORDS.find((zc) => c.zone.includes(zc.name) || zc.name.includes(c.zone)) ??
                        ZONE_COORDS[1];
                      const st = getDriverStatus(c);
                      const dx = ((idx % 3) - 1) * 14;
                      const dy = Math.floor(idx / 3) * 14;
                      return (
                        <g
                          key={c.courierId}
                          style={{ cursor: "pointer" }}
                          onClick={() => setSelectedMapDriver(c)}
                        >
                          <circle cx={z.x + dx} cy={z.y + dy} r="9" fill={st.pinColor} stroke="#FFFFFF" strokeWidth="2" />
                          <text
                            x={z.x + dx}
                            y={z.y + dy - 13}
                            textAnchor="middle"
                            fontSize="9.5"
                            fill="#0F172A"
                            fontWeight="bold"
                          >
                            {c.name}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </Box>
              </CardContent>
            </Card>
          </Grid2>

          <Grid2 size={{ xs: 12, lg: 4 }}>
            <Card sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 3 }}>
                <Typography variant="h6" fontWeight={700} gutterBottom>
                  تفاصيل السائق على الخريطة
                </Typography>
                {selectedMapDriver ? (
                  <Stack spacing={1.25}>
                    <Typography variant="subtitle1" fontWeight={800}>
                      {selectedMapDriver.name}
                    </Typography>
                    <Chip
                      size="small"
                      label={getDriverStatus(selectedMapDriver).label}
                      color={getDriverStatus(selectedMapDriver).color}
                      sx={{ alignSelf: "flex-start" }}
                    />
                    <Typography variant="body2">المنطقة: {selectedMapDriver.zone}</Typography>
                    <Typography variant="body2">
                      المركبة: {VEHICLE_LABELS[selectedMapDriver.vehicleType] ?? selectedMapDriver.vehicleType}
                    </Typography>
                    <Typography variant="body2">
                      المهام الجارية: {selectedMapDriver.activeTaskCount ?? 0}
                    </Typography>
                    <Button
                      variant="contained"
                      startIcon={<CallIcon />}
                      href={`tel:${selectedMapDriver.phone}`}
                    >
                      اتصال سريع ({selectedMapDriver.phone})
                    </Button>
                  </Stack>
                ) : (
                  <Typography variant="body2" color="text.secondary">
                    اختر نقطة سائق على الخريطة لعرض حالته والتواصل معه.
                  </Typography>
                )}
              </CardContent>
            </Card>
          </Grid2>
        </Grid2>
      )}

      {/* TAB 3: DELAY ALERTS & ADDRESS / NO-ANSWER ISSUES */}
      {tab === "alerts" && (
        <Stack spacing={2.5}>
          <Card sx={{ borderRadius: 2 }}>
            <CardContent sx={{ p: 3 }}>
              <Typography variant="h6" fontWeight={700} gutterBottom>
                تنبيهات التأخير ومشاكل العناوين / عدم رد المستلمين
              </Typography>
              <Stack spacing={2}>
                {[...returnOrders, ...delayedOrders].map((ord) => (
                  <Box key={ord.orderId} sx={{ border: "1px solid #E2E8F0", borderRadius: 2, p: 2 }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                      <Typography fontWeight={800}>{ord.trackingNumber}</Typography>
                      <Chip
                        size="small"
                        color={ord.status === "DELIVERY_FAILED" ? "error" : "warning"}
                        label={ord.failureReason || "تأخير عن الوقت المتوقع"}
                      />
                    </Stack>
                    <Typography variant="body2" sx={{ mb: 1 }}>
                      المستلم: {ord.recipient?.name} ({ord.recipient?.phone}) —{" "}
                      {ord.recipient?.address?.area} · {ord.recipient?.address?.details}
                    </Typography>
                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                      <Button
                        size="small"
                        variant="contained"
                        onClick={() => {
                          setIssueOrder(ord);
                          setIssueDetails(ord.recipient?.address?.details || "");
                        }}
                      >
                        تعديل العنوان وإعادة التوصيل
                      </Button>
                      {ord.recipient?.phone && (
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<CallIcon />}
                          href={`tel:${ord.recipient.phone}`}
                        >
                          اتصال بالمستلم
                        </Button>
                      )}
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<CallIcon />}
                        href={`tel:${ord.senderPhone}`}
                      >
                        اتصال بالمُرسِل
                      </Button>
                    </Stack>
                  </Box>
                ))}
                {delayedOrders.length === 0 && returnOrders.length === 0 && (
                  <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 4 }}>
                    لا توجد تنبيهات تأخير أو مشاكل عناوين حالياً.
                  </Typography>
                )}
              </Stack>
            </CardContent>
          </Card>
        </Stack>
      )}

      {/* TAB 4: RETURNED PARCELS */}
      {tab === "returns" && (
        <Card sx={{ borderRadius: 2 }}>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="h6" fontWeight={700} gutterBottom>
              متابعة الطرود المرتجعة حتى عودتها للمُرسِل أو المتجر
            </Typography>
            <Stack spacing={2}>
              {returnOrders.map((ord) => (
                <Box key={ord.orderId} sx={{ border: "1px solid #E2E8F0", borderRadius: 2, p: 2 }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                    <Typography fontWeight={800}>
                      {ord.trackingNumber} — {ord.merchantName || ord.senderName}
                    </Typography>
                    <Chip size="small" color="error" label={ord.failureReason || "مرتجع"} />
                  </Stack>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                    المُرسِل: {ord.senderName} ({ord.senderPhone}) · السائق:{" "}
                    {ord.assignedCourierName || "—"}
                  </Typography>
                  <Stack direction="row" spacing={1}>
                    <Button
                      size="small"
                      variant="contained"
                      color="warning"
                      onClick={() => void handleReturnToSender(ord.orderId)}
                    >
                      تأكيد إعادة الطرد للمُرسِل / المتجر
                    </Button>
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<TimelineIcon />}
                      onClick={() => setTimelineOrder(ord)}
                    >
                      السجل الزمني
                    </Button>
                  </Stack>
                </Box>
              ))}
              {returnOrders.length === 0 && (
                <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 4 }}>
                  لا توجد طرود مرتجعة بانتظار الإعادة حالياً.
                </Typography>
              )}
            </Stack>
          </CardContent>
        </Card>
      )}

      {tab === "zones" && (
        <Grid2 container spacing={3}>
          <Grid2 size={{ xs: 12, md: 5 }}>
            <Card sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 3 }}>
                <Typography variant="h6" fontWeight={700} gutterBottom>
                  إضافة المناطق المتاح الاستلام والتسليم منها
                </Typography>
                <Stack spacing={1.5} sx={{ mb: 3 }}>
                  <TextField
                    fullWidth
                    size="small"
                    label="اسم المنطقة أو الحي"
                    placeholder="مثال: الشجاعية / النصيرات"
                    value={newZoneName}
                    onChange={(e) => setNewZoneName(e.target.value)}
                  />
                  <FormControl fullWidth size="small">
                    <InputLabel>المحافظة</InputLabel>
                    <Select
                      label="المحافظة"
                      value={newZoneGov}
                      onChange={(e) => setNewZoneGov(e.target.value)}
                    >
                      <MenuItem value="NORTH_GAZA">شمال غزة</MenuItem>
                      <MenuItem value="GAZA">غزة</MenuItem>
                      <MenuItem value="MIDDLE_AREA">الوسطى</MenuItem>
                      <MenuItem value="KHAN_YUNIS">خان يونس</MenuItem>
                      <MenuItem value="RAFAH">رفح</MenuItem>
                    </Select>
                  </FormControl>
                  <Button
                    variant="contained"
                    onClick={() => {
                      void (async () => {
                        const r = await fetch("/api/admin/zones", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ name: newZoneName, governorate: newZoneGov }),
                        });
                        const d = await r.json();
                        if (!d.ok) {
                          showDialog({
                            kind: "error",
                            title: "تعذر إضافة المنطقة",
                            message: d.messageAr ?? "حدث خطأ أثناء إضافة منطقة التوصيل.",
                          });
                          return;
                        }
                        setNewZoneName("");
                        showDialog({
                          kind: "success",
                          title: "تمت إضافة المنطقة بنجاح",
                          message: "تم تفعيل المنطقة الجديدة وإتاحتها للاستلام والتسليم.",
                        });
                        await loadData();
                      })();
                    }}
                  >
                    إضافة المنطقة
                  </Button>
                </Stack>

                <Stack spacing={1}>
                  {serviceZones.map((z) => (
                    <Box
                      key={z.id}
                      sx={{
                        border: "1px solid #E2E8F0",
                        borderRadius: 2,
                        p: 1.25,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <Box>
                        <Typography variant="body2" fontWeight={700}>{z.name}</Typography>
                        <Typography variant="caption" color="text.secondary">{governorateLabel(z.governorate)}</Typography>
                      </Box>
                      <Stack direction="row" spacing={1}>
                        <Button
                          size="small"
                          variant="outlined"
                          color={z.isActive ? "warning" : "primary"}
                          onClick={() => {
                            void (async () => {
                              await fetch(`/api/admin/zones/${z.id}`, {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ isActive: !z.isActive }),
                              });
                              await loadData();
                            })();
                          }}
                        >
                          {z.isActive ? "تعطيل" : "تفعيل"}
                        </Button>
                        <Button
                          size="small"
                          color="error"
                          onClick={() => {
                            void (async () => {
                              await fetch(`/api/admin/zones/${z.id}`, { method: "DELETE" });
                              await loadData();
                            })();
                          }}
                        >
                          حذف
                        </Button>
                      </Stack>
                    </Box>
                  ))}
                </Stack>
              </CardContent>
            </Card>
          </Grid2>

          <Grid2 size={{ xs: 12, md: 7 }}>
            <Card sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 3 }}>
                <Typography variant="h6" fontWeight={700} gutterBottom>
                  التسعيرة الثابتة بين المناطق (للعرض فقط)
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  إضافة وتحديث الأسعار والعمولات والعمليات المالية تتم حصرياً عبر لوحة الأدمن.
                </Typography>

                <TableContainer>
                  <Table sx={{ minWidth: 460 }}>
                    <colgroup>
                      <col style={{ width: "50%" }} />
                      <col style={{ width: "25%" }} />
                      <col style={{ width: "25%" }} />
                    </colgroup>
                    <TableHead>
                      <TableRow>
                        <TableCell>المسار بين المنطقتين</TableCell>
                        <TableCell>القياسي (₪)</TableCell>
                        <TableCell>السريع (₪)</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {zonePricingRules.map((rule) => (
                        <TableRow key={rule.id} hover>
                          <TableCell sx={{ fontWeight: 700 }}>
                            {rule.fromZone} ↔ {rule.toZone}
                          </TableCell>
                          <TableCell>
                            <CurrencyText amount={rule.fixedFee} />
                          </TableCell>
                          <TableCell>
                            <CurrencyText amount={rule.expressFee ?? Math.round(rule.fixedFee * 1.5)} />
                          </TableCell>
                        </TableRow>
                      ))}
                      {zonePricingRules.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={3} align="center" sx={{ py: 3, color: "text.secondary" }}>
                            لا توجد تسعيرات ثابتة مضافة بعد.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>
              </CardContent>
            </Card>
          </Grid2>
        </Grid2>
      )}

      {tab === "ads" && (
        <AdBannerManager
          ads={ads}
          onRefresh={loadData}
          onFeedback={(severity, text) =>
            severity === "info"
              ? showToast(text, "info")
              : showDialog({
                  kind: severity,
                  title: severity === "error" ? "تعذر تنفيذ العملية" : "تمت العملية بنجاح",
                  message: text,
                })
          }
        />
      )}

      {tab === "merchants" && <MerchantInbox />}
      {tab === "couriers" && <CourierRequestsPanel />}

      {tab === "complaints" && (
        <Card sx={{ borderRadius: 2 }}>
          <CardContent sx={{ p: 2.5 }}>
            <Typography variant="h6" fontWeight={700} gutterBottom>
              الشكاوى الواردة من العملاء
            </Typography>
            {!canSupport && (
              <Alert severity="warning" sx={{ mb: 2, borderRadius: 2 }}>
                ليس لديك صلاحية إدارة الشكاوى (`support:manage`) من الأدمن.
              </Alert>
            )}
            <Stack spacing={2}>
              {complaints.map((c) => (
                <Box
                  key={c.complaintId}
                  sx={{ border: "1px solid #E2E8F0", borderRadius: 2, p: 2 }}
                >
                  <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                    <Typography fontWeight={700}>
                      {c.customerName || "عميل بتكه"} {c.customerPhone ? `(${c.customerPhone})` : ""}
                      {c.trackingNumber ? ` — ${c.trackingNumber}` : ""}
                    </Typography>
                    <Chip label={complaintStatusLabel(c.status)} size="small" color="primary" />
                  </Stack>
                  <Typography variant="body2" sx={{ mb: 1.5 }}>
                    {c.message}
                  </Typography>
                  {canSupport && (
                    <Stack direction="row" spacing={1}>
                      <TextField
                        fullWidth
                        size="small"
                        placeholder="اكتب رد المتابعة..."
                        value={replyByComplaint[c.complaintId] ?? ""}
                        onChange={(e) =>
                          setReplyByComplaint((p) => ({ ...p, [c.complaintId]: e.target.value }))
                        }
                      />
                      <Button variant="contained" onClick={() => void handleReplyComplaint(c.complaintId)}>
                        إرسال الرد
                      </Button>
                    </Stack>
                  )}
                </Box>
              ))}
              {complaints.length === 0 && (
                <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 3 }}>
                  لا توجد شكاوى مسجلة حالياً.
                </Typography>
              )}
            </Stack>
          </CardContent>
        </Card>
      )}

      {/* Timeline & Quick Contact Dialog */}
      <Dialog open={Boolean(timelineOrder)} onClose={() => setTimelineOrder(null)} fullWidth maxWidth="sm">
        <DialogTitle fontWeight={800}>
          السجل الزمني والتواصل — {timelineOrder?.trackingNumber}
        </DialogTitle>
        <DialogContent>
          {timelineOrder && (
            <Stack spacing={2} sx={{ mt: 1 }}>
              <Box sx={{ bgcolor: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 2, p: 1.5 }}>
                {(() => {
                  const prog = getOpsDeliveryProgress(timelineOrder);
                  const opsSteps = [
                    "طلب جديد",
                    "موافقة العمليات",
                    "بانتظار السائق",
                    "قبول السائق",
                    "تم الاستلام",
                    "في الطريق",
                    "تم التسليم",
                  ];
                  return (
                    <Box sx={{ mb: 1.75 }}>
                      <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.75 }}>
                        <Typography variant="caption" fontWeight={800} color={`${prog.color}.main`}>
                          المرحلة الحالية: {prog.label}
                        </Typography>
                        <Typography variant="caption" fontWeight={700} color="text.secondary">
                          {prog.percent}%
                        </Typography>
                      </Stack>
                      <Stepper
                        activeStep={Math.max(0, prog.step - 1)}
                        alternativeLabel
                        sx={{
                          "& .MuiStepLabel-label": {
                            fontSize: "0.65rem",
                            fontWeight: 700,
                            mt: 0.5,
                          },
                          "& .MuiStepIcon-root": {
                            fontSize: 18,
                          },
                          "& .MuiStepConnector-root.Mui-active .MuiStepConnector-line, & .MuiStepConnector-root.Mui-completed .MuiStepConnector-line": {
                            borderColor: "#1241B0",
                          },
                        }}
                      >
                        {opsSteps.map((label, idx) => (
                          <Step key={label} completed={prog.step >= idx + 1}>
                            <StepLabel>{label}</StepLabel>
                          </Step>
                        ))}
                      </Stepper>
                    </Box>
                  );
                })()}
                <Typography variant="body2" fontWeight={700}>
                  تفاصيل الطرد: {timelineOrder.parcelBrief || "طرد"} ({timelineOrder.serviceType || "STANDARD"})
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block">
                  الاستلام: {timelineOrder.senderName} ({timelineOrder.senderPhone}) —{" "}
                  {timelineOrder.senderAddress?.area} · {timelineOrder.senderAddress?.details}
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block">
                  التسليم: {timelineOrder.recipient?.name} ({timelineOrder.recipient?.phone}) —{" "}
                  {timelineOrder.recipient?.address?.area} · {timelineOrder.recipient?.address?.details}
                </Typography>
                {timelineOrder.quote && (
                  <Typography variant="caption" color="primary" fontWeight={700} display="block">
                    سعر التوصيل: {timelineOrder.quote.feeAmount} ₪
                  </Typography>
                )}
              </Box>
              <PaymentReceiptSection
                payment={timelineOrder.payment}
                trackingNumber={timelineOrder.trackingNumber}
                orderId={timelineOrder.orderId}
                onDecided={(message) => {
                  setTimelineOrder(null);
                  showDialog({ kind: "info", title: "مراجعة الدفع", message });
                  void loadData();
                }}
              />
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<CallIcon />}
                  href={`tel:${timelineOrder.senderPhone}`}
                >
                  المُرسِل: {timelineOrder.senderName}
                </Button>
                {timelineOrder.recipient?.phone && (
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<CallIcon />}
                    href={`tel:${timelineOrder.recipient.phone}`}
                  >
                    المستلِم: {timelineOrder.recipient.name}
                  </Button>
                )}
                {timelineOrder.assignedCourierPhone && (
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<CallIcon />}
                    href={`tel:${timelineOrder.assignedCourierPhone}`}
                  >
                    السائق: {timelineOrder.assignedCourierName}
                  </Button>
                )}
              </Stack>
              <Divider />
              <Stack spacing={1}>
                {(timelineOrder.timeline ?? []).map((ev, i) => {
                  const noteAr = translateTimelineNote(ev.note);
                  return (
                  <Box key={i} sx={{ bgcolor: "#F8FAFC", p: 1.25, borderRadius: 2, border: "1px solid #E2E8F0" }}>
                    <Stack direction="row" justifyContent="space-between">
                      <Typography variant="body2" fontWeight={700}>
                        {translateTimelineStatus(ev.status)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {new Date(ev.occurredAt).toLocaleString("ar-EG")}
                      </Typography>
                    </Stack>
                    {noteAr && (
                      <Typography variant="caption" color="text.secondary">
                        {noteAr}
                      </Typography>
                    )}
                  </Box>
                  );
                })}
              </Stack>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTimelineOrder(null)}>إغلاق</Button>
        </DialogActions>
      </Dialog>

      {eta.dialog}

      {/* Manual stage update when the courier has no connection */}
      <Dialog open={Boolean(stageOrder)} onClose={() => setStageOrder(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>تحديث مرحلة الطرد — {stageOrder?.trackingNumber}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            تأكد من السائق {stageOrder?.assignedCourierName} أولاً. يصل الزبون إشعار بالمرحلة الجديدة.
          </Typography>
          {stageOrder?.assignedCourierPhone && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<CallIcon />}
              href={`tel:${stageOrder.assignedCourierPhone}`}
              sx={{ mb: 2 }}
            >
              اتصال بالسائق
            </Button>
          )}
          <TextField select fullWidth label="وصل الطرد إلى مرحلة" value={stage} onChange={(e) => setStage(e.target.value)}>
            {nextStages(stageOrder?.status ?? "").map((s) => (
              <MenuItem key={s} value={s}>
                {translateTimelineStatus(s)}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            fullWidth
            multiline
            rows={2}
            label={stage === "DELIVERY_FAILED" ? "سبب التعذر (مطلوب)" : "ملاحظة (اختيارية، تظهر في السجل)"}
            value={stageNote}
            onChange={(e) => setStageNote(e.target.value)}
            sx={{ mt: 2 }}
          />
          {stage === "DELIVERED" && (
            <Alert severity="warning" sx={{ mt: 2 }}>
              هذا يغلق الطلب نهائياً ولا يمكن التراجع عنه.
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setStageOrder(null)}>إلغاء</Button>
          <Button
            variant="contained"
            disabled={!stage || (stage === "DELIVERY_FAILED" && !stageNote.trim())}
            onClick={() => void handleSetStage()}
          >
            تأكيد المرحلة
          </Button>
        </DialogActions>
      </Dialog>

      {/* Resolve Address / Delay Issue Dialog */}
      <Dialog open={Boolean(issueOrder)} onClose={() => setIssueOrder(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>حل مشكلة العنوان / إعادة التوصيل</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            multiline
            rows={3}
            label="العنوان المحدّث أو تعليمات للمندوب"
            value={issueDetails}
            onChange={(e) => setIssueDetails(e.target.value)}
            sx={{ mt: 1 }}
          />
          {issueOrder?.status === "DELIVERY_FAILED" && (
            <TextField
              select
              fullWidth
              label="من يعيد المحاولة؟"
              value={retryCourier}
              onChange={(e) => setRetryCourier(e.target.value as "SAME" | "RELEASE")}
              sx={{ mt: 2 }}
            >
              <MenuItem value="SAME">نفس السائق (الطرد معه)</MenuItem>
              <MenuItem value="RELEASE">سائق آخر (يصبح الطلب متاحاً)</MenuItem>
            </TextField>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setIssueOrder(null)}>إلغاء</Button>
          <Button variant="contained" onClick={() => void handleResolveIssue()}>
            حفظ وإعادة للمحاولة
          </Button>
        </DialogActions>
      </Dialog>

      {/* Reject Order Dialog */}
      <Dialog open={Boolean(rejectOrder)} onClose={() => setRejectOrder(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>رفض الطلب — {rejectOrder?.trackingNumber}</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            multiline
            rows={2}
            label="سبب الرفض (يظهر للزبون)"
            placeholder="مثال: المنطقة خارج نطاق التغطية حالياً"
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRejectOrder(null)}>إلغاء</Button>
          <Button
            variant="contained"
            color="error"
            onClick={() => {
              if (rejectOrder) {
                void handleOpsDecision(rejectOrder.orderId, "REJECTED", rejectNote);
              }
            }}
          >
            تأكيد الرفض
          </Button>
        </DialogActions>
      </Dialog>
    </DashboardShell>
  );
}
