import { useEffect, useState } from "react";
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  Grid2,
  InputAdornment,
  InputLabel,
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import {
  AccountBalanceWalletOutlined as WalletIcon,
  CampaignOutlined as AdIcon,
  CheckCircleOutline as ActiveIcon,
  CloudUploadOutlined as UploadIcon,
  DashboardOutlined as DashboardIcon,
  DeleteOutline as DeleteIcon,
  GroupOutlined as EntitiesIcon,
  LocalShippingOutlined as OrdersIcon,
  ManageAccountsOutlined as StaffIcon,
  PriceChangeOutlined as PriceChangeIcon,
  Search as SearchIcon,
  SecurityOutlined as SecurityIcon,
  StorefrontOutlined as StoreIcon,
  SupportAgentOutlined as SupportIcon,
} from "@mui/icons-material";
import { DashboardShell } from "../../components/DashboardShell.tsx";
import { DiscountCodesSection } from "../../components/DiscountCodesSection.tsx";
import { KpiGrid, KpiStatCard } from "../../components/KpiStatCard.tsx";
import { CurrencyText, TableActionsCell } from "../../components/TablePrimitives.tsx";
import { useNotify } from "../../components/NotificationProvider.tsx";
import { useRealtimeNotifications } from "../../hooks/useRealtimeNotifications.ts";
import {
  PaymentReceiptSection,
  type OrderPaymentInfo,
} from "../../components/PaymentReceiptPreview.tsx";
import { DeliveryProof } from "../../components/DeliveryProof.tsx";
import { CourierDeductionPanel } from "../../components/CourierDeductionPanel.tsx";
import { CancelRequestsPanel, RefundsPanel } from "../../components/PendingRequests.tsx";
import { readReceiptFileAsDataUrl } from "../../utils/imageReceipt.ts";
import { complaintStatusLabel, governorateLabel } from "../../utils/labels.ts";
import { MerchantInbox } from "../../components/MerchantInbox.tsx";
import { OrderBoard } from "../../components/OrderBoard.tsx";
import { CouriersSection } from "../../components/CouriersSection.tsx";
import { CustomersSection } from "../../components/CustomersSection.tsx";
import { StageUpdateDialog, type StageOrder } from "../../components/StageUpdateDialog.tsx";
import { type OrderRatingView } from "../../components/OrderRatingSummary.tsx";
import { useLiveRefresh } from "../../hooks/useLiveRefresh.ts";
import { mergeCourierLive, useCourierLive } from "../../hooks/useCourierLive.ts";
import { useOlderOrders } from "../../hooks/useOlderOrders.ts";
import { LoadOlderButton } from "../../components/LoadOlderButton.tsx";
import { PayoutDialog, type PayoutTarget } from "./PayoutDialog.tsx";
import { canEditOrderAddress, OrderAddressEditDialog } from "../../components/OrderAddressEditDialog.tsx";
import { SortingCenterPanel, type SortingHubItem } from "../../components/SortingCenterPanel.tsx";

interface AdminOverview {
  acceptingOrders: boolean;
  pauseMessageAr: string;
  blackoutEnabled?: boolean;
  blackoutStart?: string;
  blackoutEnd?: string;
  currentlyAcceptingOrders?: boolean;
  effectivePauseMessageAr?: string | null;
  driverCommissionPct?: number;
  pricingRule: { baseFee: number; perKmRate: number };
  paymentSettings?: {
    paymentBeneficiary: string;
    bankName: string;
    bankAccountNumber: string;
    walletName: string;
    walletNumber: string;
    supportPhone?: string;
    paymentNoteAr: string;
    paymentQr?: string;
    bankTransferEnabled: boolean;
    eWalletEnabled: boolean;
  };
  serviceZones?: Array<{
    id: string;
    name: string;
    governorate: string;
    isActive: boolean;
    deliveryFee?: number | null;
  }>;
  sortingHubs?: SortingHubItem[];
  zonePricingRules?: Array<{
    id: string;
    fromZone: string;
    toZone: string;
    fixedFee: number;
    expressFee?: number | null;
    distanceKm?: number | null;
  }>;
  b2cCount: number;
  b2bCount: number;
  orders: Array<{
    rating?: OrderRatingView | null;
    etaMinutes?: number | null;
    orderId: string;
    trackingNumber: string;
    orderType?: "B2C" | "B2B";
    merchantName?: string | null;
    senderName?: string;
    senderPhone?: string;
    senderAddress?: { area?: string; governorate?: string; details?: string };
    recipient?: {
      name?: string;
      phone?: string;
      address?: { area?: string; governorate?: string; details?: string };
    };
    parcelBrief?: string;
    serviceType?: string;
    quote?: { feeAmount: number; currency: string };
    payment?: OrderPaymentInfo | null;
    status: string;
    opsStatus?: "PENDING" | "APPROVED" | "REJECTED";
    opsNote?: string | null;
    courierAccept?: "NONE" | "PENDING" | "ACCEPTED" | "REJECTED";
    failureReason?: string | null;
    assignedCourierName: string | null;
    assignedCourierPhone?: string | null;
    driverFee?: number | null;
    courierDue?: number;
    platformNet?: number;
    timeline?: Array<{ status: string; note?: string | null; occurredAt: string }>;
    createdAt?: string;
  }>;
  couriers: Array<{
    courierId: string;
    name: string;
    phone?: string;
    zone: string;
    vehicleType?: string;
    vehicleName?: string;
    avatarUrl?: string | null;
    maxWeightKg?: number;
    isActive?: boolean;
    deliveredCount?: number;
    earningsBalance?: number;
    deductedTotal?: number;
    codCustody?: number;
    paidTotal?: number;
    balanceDue?: number;
    shiftStart?: string;
    shiftEnd?: string;
    bankName?: string;
    bankAccountNumber?: string;
    walletNumber?: string;
  }>;
  merchants?: Array<{
    merchantId: string;
    name: string;
    email: string;
    isActive: boolean;
    approvalStatus?: "PENDING" | "APPROVED" | "REJECTED";
    settlementMode?: "DELIVERY_ONLY" | "PARCEL_AND_DELIVERY";
    parcelTotal?: number;
    settlementOwed?: number;
    baseFee: number;
    perKmRate: number;
    feePayer: string;
    orderCount: number;
    totalFees: number;
    paidTotal?: number;
    balanceDue?: number;
  }>;
  olderOrdersCursor?: string | null;
  kpis?: {
    totalRevenue: number;
    platformCommission: number;
    totalCourierDues?: number;
    deliveredCount: number;
    failedCount: number;
    deliveryRate: number;
    returnRate: number;
  };
  auditEntries: Array<{
    entryId: string;
    actorId: string;
    actionType: string;
    targetEntityId: string;
    occurredAt: string;
  }>;
  ads?: Array<{
    id: string;
    title: string;
    imageData: string;
    linkUrl: string | null;
    objectPos: string;
  }>;
  staffUsers?: Array<{
    staffId: string;
    email: string;
    roleName: string;
    permissions: string[];
    isActive: boolean;
    shiftStart?: string;
    shiftEnd?: string;
    bankName?: string;
    bankAccountNumber?: string;
    walletNumber?: string;
  }>;
  complaints?: Array<{
    complaintId: string;
    customerId: string;
    customerName?: string;
    customerPhone?: string | null;
    orderId: string | null;
    trackingNumber?: string | null;
    message: string;
    status: string;
  }>;
}

const ALL_PERMISSIONS = [
  { key: "dispatch:assign", label: "توكيل المناديب" },
  { key: "orders:monitor", label: "متابعة طلبات العملاء والمتاجر" },
  { key: "support:manage", label: "إدارة الشكاوى" },
  { key: "pricing:edit", label: "تعديل التسعير" },
  { key: "refund:approve", label: "اعتماد الاستردادات" },
  { key: "audit:view", label: "عرض سجل التدقيق" },
];

async function compressImageToWebP(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const maxWidth = 1200;
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("Canvas unavailable"));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const webpData = canvas.toDataURL("image/webp", 0.8);
      URL.revokeObjectURL(url);
      resolve(webpData);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Invalid image"));
    };
    img.src = url;
  });
}

export function AdminView() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [stageOrder, setStageOrder] = useState<StageOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<
    "overview" | "sorting" | "customers" | "entities" | "finance" | "pricing" | "ads" | "staff" | "complaints" | "merchants" | "couriers" | "discounts" | "audit"
  >("overview");
  const [newCourierName, setNewCourierName] = useState("");
  const [newCourierPhone, setNewCourierPhone] = useState("");
  const [newCourierPassword, setNewCourierPassword] = useState("");
  const [newCourierZone, setNewCourierZone] = useState("غزة");
  const [newCourierVehicle, setNewCourierVehicle] = useState("CAR");
  const [newCourierShiftStart, setNewCourierShiftStart] = useState("08:00");
  const [newCourierShiftEnd, setNewCourierShiftEnd] = useState("16:00");
  const [shiftEdits, setShiftEdits] = useState<Record<string, { start: string; end: string }>>({});
  const [newMerchantName, setNewMerchantName] = useState("");
  const [newMerchantEmail, setNewMerchantEmail] = useState("");
  const [newMerchantPassword, setNewMerchantPassword] = useState("");
  const [newZoneInput, setNewZoneInput] = useState("");
  const [newZoneGovernorate, setNewZoneGovernorate] = useState("GAZA");
  const [driverCommissionPct, setDriverCommissionPct] = useState(75);
  const [replyByComplaint, setReplyByComplaint] = useState<Record<string, string>>({});
  const [adTitle, setAdTitle] = useState("");
  const [adLinkUrl, setAdLinkUrl] = useState("");
  const [adObjectPos, setAdObjectPos] = useState("center");
  const [adWebpData, setAdWebpData] = useState("");
  const [adSizeKb, setAdSizeKb] = useState<number>(0);
  const [staffEmail, setStaffEmail] = useState("");
  const [staffPassword, setStaffPassword] = useState("");
  const [staffRoleName, setStaffRoleName] = useState("موظف متابعة ورقابة");
  const [staffPerms, setStaffPerms] = useState<string[]>(["dispatch:assign", "orders:monitor"]);
  const [staffShiftStart, setStaffShiftStart] = useState("08:00");
  const [staffShiftEnd, setStaffShiftEnd] = useState("16:00");
  const [auditSearch, setAuditSearch] = useState("");
  const [financePeriod, setFinancePeriod] = useState<"ALL" | "MONTH" | "YEAR">("MONTH");
  const [financeMonth, setFinanceMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [financeYear, setFinanceYear] = useState(() => String(new Date().getFullYear()));
  const [baseFee, setBaseFee] = useState(10);
  const [intakePauseMessage, setIntakePauseMessage] = useState("تم إيقاف استقبال الطلبات مؤقتاً للصيانة");
  const [blackoutEnabled, setBlackoutEnabled] = useState(false);
  const [blackoutStart, setBlackoutStart] = useState("22:00");
  const [blackoutEnd, setBlackoutEnd] = useState("08:00");
  const [paymentBeneficiary, setPaymentBeneficiary] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [walletName, setWalletName] = useState("");
  const [walletNumber, setWalletNumber] = useState("");
  const [supportPhone, setSupportPhone] = useState("");
  const [paymentNoteAr, setPaymentNoteAr] = useState(
    "يرجى التحويل وإرفاق رقم التتبع في ملاحظات الحوالة عند الدفع",
  );
  const [bankTransferEnabled, setBankTransferEnabled] = useState(true);
  const [eWalletEnabled, setEWalletEnabled] = useState(true);
  const [zoneFrom, setZoneFrom] = useState("");
  const [zoneTo, setZoneTo] = useState("");
  const [zoneFixedFee, setZoneFixedFee] = useState("");
  const [zoneExpressFee, setZoneExpressFee] = useState("");
  const [zoneDistanceKm, setZoneDistanceKm] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<AdminOverview["orders"][number] | null>(null);
  const [addressEditOpen, setAddressEditOpen] = useState(false);
  const { showDialog, showConfirm, showToast } = useNotify();
  const [payoutTarget, setPayoutTarget] = useState<PayoutTarget | null>(null);
  const older = useOlderOrders(overview?.orders, overview?.olderOrdersCursor);

  function setFeedback(
    fb: { severity: "success" | "error" | "info"; text: string } | null,
  ) {
    if (!fb) return;
    if (fb.severity === "info") {
      showToast(fb.text, "info");
      return;
    }
    showDialog({
      kind: fb.severity,
      title: fb.severity === "error" ? "تعذر تنفيذ العملية" : "تمت العملية بنجاح",
      message: fb.text,
    });
  }

  async function loadOverview(silent = false) {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/admin/overview");
      const data = await res.json();
      if (data.ok) {
        setOverview(data);
        setBaseFee(data.pricingRule.baseFee);
        if (typeof data.driverCommissionPct === "number") {
          setDriverCommissionPct(data.driverCommissionPct);
        }
        if (typeof data.pauseMessageAr === "string") {
          setIntakePauseMessage(data.pauseMessageAr);
        }
        if (typeof data.blackoutEnabled === "boolean") {
          setBlackoutEnabled(data.blackoutEnabled);
        }
        if (typeof data.blackoutStart === "string") {
          setBlackoutStart(data.blackoutStart);
        }
        if (typeof data.blackoutEnd === "string") {
          setBlackoutEnd(data.blackoutEnd);
        }
        if (data.paymentSettings) {
          setPaymentBeneficiary(data.paymentSettings.paymentBeneficiary);
          setBankName(data.paymentSettings.bankName);
          setBankAccountNumber(data.paymentSettings.bankAccountNumber);
          setWalletName(data.paymentSettings.walletName);
          setWalletNumber(data.paymentSettings.walletNumber);
          setSupportPhone(data.paymentSettings.supportPhone ?? "");
          setPaymentNoteAr(data.paymentSettings.paymentNoteAr);
          setBankTransferEnabled(data.paymentSettings.bankTransferEnabled);
          setEWalletEnabled(data.paymentSettings.eWalletEnabled);
        }
        if (!zoneFrom && data.serviceZones?.length) {
          setZoneFrom(data.serviceZones[0].name);
          setZoneTo(data.serviceZones[1]?.name ?? data.serviceZones[0].name);
        }
      }
    } catch {
      setFeedback({ severity: "error", text: "تعذر تحميل بيانات لوحة التحكم" });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  useLiveRefresh(() => void loadOverview(true));
  useCourierLive((live) =>
    setOverview((prev) => (prev ? { ...prev, couriers: mergeCourierLive(prev.couriers, live) } : prev)),
  );

  useRealtimeNotifications("admin", "admin", (ev) => {
    showToast(`${ev.titleAr}: ${ev.bodyAr}`, "info");
    void loadOverview();
  });

  function getAdminDeliveryProgress(ord: AdminOverview["orders"][number]): {
    percent: number;
    label: string;
    color: "primary" | "success" | "warning" | "error";
  } {
    if (ord.opsStatus === "REJECTED" || ord.status === "CANCELLED") {
      return { percent: 100, label: "مرفوض / ملغي", color: "error" };
    }
    if (ord.status === "DELIVERY_FAILED" || ord.status === "RETURNED_TO_SENDER") {
      return { percent: 85, label: "تعذر التسليم / مرتجع", color: "error" };
    }
    if (ord.status === "DELIVERED") {
      return { percent: 100, label: "7/7 تم التسليم", color: "success" };
    }
    if (ord.status === "OUT_FOR_DELIVERY") {
      return { percent: 85, label: "6/7 في الطريق للتسليم", color: "primary" };
    }
    if (ord.status === "PARCEL_PICKED_UP" || ord.status === "PICKED_UP") {
      return { percent: 71, label: "5/7 تم الاستلام من المرسل", color: "primary" };
    }
    if (ord.courierAccept === "ACCEPTED") {
      return { percent: 57, label: "4/7 قبل السائق المهمة", color: "primary" };
    }
    if (ord.courierAccept === "PENDING" || (ord.assignedCourierName && ord.courierAccept !== "REJECTED")) {
      return { percent: 42, label: "3/7 بانتظار قبول السائق", color: "warning" };
    }
    if (ord.opsStatus === "APPROVED") {
      return { percent: 28, label: "2/7 موافقة العمليات", color: "primary" };
    }
    return { percent: 14, label: "1/7 طلب جديد", color: "warning" };
  }

  async function toggleIntake() {
    if (!overview) return;
    const res = await fetch("/api/admin/intake", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        acceptingOrders: !overview.acceptingOrders,
        pauseMessageAr: intakePauseMessage,
        blackoutEnabled,
        blackoutStart,
        blackoutEnd,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      setFeedback({
        severity: "info",
        text: data.acceptingOrders
          ? "تم تفعيل استقبال الطلبات"
          : "تم إيقاف استقبال الطلبات مؤقتاً",
      });
      await loadOverview();
    }
  }

  async function saveIntakeSchedule() {
    if (!overview) return;
    const res = await fetch("/api/admin/intake", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        acceptingOrders: overview.acceptingOrders,
        pauseMessageAr: intakePauseMessage,
        blackoutEnabled,
        blackoutStart,
        blackoutEnd,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showDialog({
        kind: "success",
        title: "تم حفظ جدول إيقاف الطلبات",
        message: blackoutEnabled
          ? `سيتم إيقاف استقبال الطلبات من المتاجر والزبائن يومياً من ${blackoutStart} إلى ${blackoutEnd}.`
          : "تم تعطيل الإيقاف المجدول؛ استقبال الطلبات يتبع الحالة اليدوية.",
      });
      await loadOverview();
    } else {
      showDialog({
        kind: "error",
        title: "تعذر حفظ الإعدادات",
        message: data.messageAr ?? "يرجى التحقق من صيغة الوقت.",
      });
    }
  }

  async function savePricing() {
    const res = await fetch("/api/admin/pricing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseFee, driverCommissionPct }),
    });
    const data = await res.json();
    if (data.ok) {
      setFeedback({ severity: "success", text: "تم تحديث قواعد التسعير والعمولات" });
      await loadOverview();
    }
  }

  const [paymentQr, setPaymentQr] = useState("");
  const savedQr = overview?.paymentSettings?.paymentQr;
  useEffect(() => setPaymentQr(savedQr ?? ""), [savedQr]);

  async function savePaymentSettings() {
    const res = await fetch("/api/admin/payment-settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        paymentBeneficiary,
        bankName,
        bankAccountNumber,
        walletName,
        walletNumber,
        supportPhone,
        paymentNoteAr,
        bankTransferEnabled,
        eWalletEnabled,
        paymentQr,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      setFeedback({
        severity: "success",
        text: "تم حفظ إعدادات الدفع الإلكتروني وملخص الرسوم وتحديثها للعملاء",
      });
      await loadOverview();
    }
  }

  const translateAuditActor = (actorId: string) => {
    if (actorId === "staff_ops") return "فريق العمليات / الإدارة";
    if (actorId === "admin") return "مدير النظام";
    if (actorId === "system") return "النظام الآلي";
    const staff = overview?.staffUsers?.find((s) => s.staffId === actorId);
    if (staff) return `${staff.email} (${staff.roleName})`;
    return actorId;
  };

  const translateAuditAction = (actionType: string) => {
    const map: Record<string, string> = {
      DISPATCH_ASSIGN_COURIER: "تعيين مندوب توصيل للطلب",
      REFUND_DECISION: "قرار استرداد مالي",
      COD_SETTLEMENT_RECEIVED: "استلام وتصفير عهدة التحصيل النقدي",
      DRIVER_PAYOUT_APPROVED: "اعتماد صرف مستحقات السائق",
      MERCHANT_SETTLEMENT_COMPLETED: "تسوية مستحقات المتجر",
      OPS_APPROVED: "موافقة العمليات على الطلب",
      OPS_REJECTED: "رفض الطلب من العمليات",
      PRICING_UPDATED: "تحديث قواعد التسعير",
      INTAKE_UPDATED: "تحديث حالة استقبال الطلبات",
      PAYMENT_CONFIRMED: "تأكيد استلام الدفع",
      PAYMENT_REJECTED: "رفض إشعار الدفع",
      CANCEL_REQUEST_DECISION: "قرار طلب إلغاء",
      STAFF_UPDATED: "تحديث بيانات وصلاحيات الموظف",
      COMPLAINT_REPLIED: "الرد على شكوى عميل",
    };
    return map[actionType] ?? actionType;
  };

  const translateAuditTarget = (targetId: string) => {
    const matchedOrder = overview?.orders?.find((o) => o.orderId === targetId);
    if (matchedOrder) return `طرد (${matchedOrder.parcelBrief})`;
    const matchedDriver = overview?.couriers?.find((c) => c.courierId === targetId);
    if (matchedDriver) return `مندوب: ${matchedDriver.name}`;
    const matchedMerchant = overview?.merchants?.find((m) => m.merchantId === targetId);
    if (matchedMerchant) return `متجر: ${matchedMerchant.name}`;
    if (targetId.startsWith("ord_")) return `طلب (${targetId})`;
    if (targetId.startsWith("drv_")) return `مندوب (${targetId})`;
    if (targetId.startsWith("merch_")) return `متجر (${targetId})`;
    if (targetId.startsWith("cmp_")) return `شكوى (${targetId})`;
    if (targetId.startsWith("ref_")) return `طلب استرداد (${targetId})`;
    return targetId;
  };

  const filteredAudit = (overview?.auditEntries ?? []).filter((entry) => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.actorId.toLowerCase().includes(q) ||
      translateAuditActor(entry.actorId).toLowerCase().includes(q) ||
      entry.actionType.toLowerCase().includes(q) ||
      translateAuditAction(entry.actionType).toLowerCase().includes(q) ||
      entry.targetEntityId.toLowerCase().includes(q) ||
      translateAuditTarget(entry.targetEntityId).toLowerCase().includes(q)
    );
  });

  return (
    <DashboardShell
      portalTitle="لوحة الإدارة"
      pageTitle="لوحة التحكم المركزية"
      pageSubtitle="إدارة الطلبات، التعيين اليدوي للمندوبين، التسعير، وسجل التدقيق"
      navItems={[
        { id: "overview", label: "لوحة التحكم والتعيين", icon: <DashboardIcon fontSize="small" /> },
        { id: "sorting", label: "فرز المتاجر ونقاط الفرز", icon: <EntitiesIcon fontSize="small" /> },
        { id: "customers", label: "العملاء", icon: <EntitiesIcon fontSize="small" /> },
        { id: "entities", label: "السائقون والمتاجر", icon: <EntitiesIcon fontSize="small" /> },
        { id: "finance", label: "المالية والتقارير", icon: <WalletIcon fontSize="small" /> },
        { id: "pricing", label: "المناطق والتسعير", icon: <PriceChangeIcon fontSize="small" /> },
        { id: "ads", label: "إعلانات التطبيق (WebP)", icon: <AdIcon fontSize="small" /> },
        { id: "staff", label: "الصلاحيات والموظفون", icon: <StaffIcon fontSize="small" /> },
        { id: "complaints", label: "الشكاوى والدعم", icon: <SupportIcon fontSize="small" /> },
        { id: "merchants", label: "رسائل المتاجر", icon: <SupportIcon fontSize="small" /> },
        { id: "couriers", label: "المناديب", icon: <EntitiesIcon fontSize="small" /> },
        { id: "discounts", label: "أكواد الخصم", icon: <PriceChangeIcon fontSize="small" /> },
        { id: "audit", label: "سجل التدقيق", icon: <SecurityIcon fontSize="small" /> },
      ]}
      activeNavId={tab}
      onSelectNav={(id) =>
        setTab(
          id as
          | "overview"
          | "sorting"
          | "customers"
          | "entities"
          | "finance"
          | "couriers"
          | "discounts"
          | "pricing"
          | "ads"
          | "staff"
          | "complaints"
          | "merchants"
          | "audit",
        )
      }
      userTitle="مدير العمليات (RBAC)"
      userSubtitle="مركز إداري موحد — قطاع غزة"
      logoutHref="/login/admin"
      headerAction={
        overview && (
          <Button
            variant="outlined"
            size="small"
            color={overview.acceptingOrders ? "warning" : "primary"}
            onClick={() => void toggleIntake()}
            sx={{ borderRadius: 999, px: 2.5, fontWeight: 700 }}
          >
            {overview.acceptingOrders
              ? "إيقاف استقبال الطلبات مؤقتاً"
              : "إعادة فتح استقبال الطلبات"}
          </Button>
        )
      }
    >
      {loading && <LinearProgress sx={{ mb: 3, borderRadius: 1 }} />}

      {overview && tab === "overview" && (
        <Stack spacing={3}>
          <CancelRequestsPanel />
          {/* Standardized KPI Grid */}
          <KpiGrid columns={{ xs: 1, sm: 2, lg: 4 }}>
            <KpiStatCard
              title="طلبات الأفراد (B2C)"
              value={overview.b2cCount}
              icon={<OrdersIcon color="primary" />}
            />
            <KpiStatCard
              title="طلبات المتاجر (B2B)"
              value={overview.b2bCount}
              icon={<StoreIcon color="primary" />}
            />
            <KpiStatCard
              title="حالة استقبال الطلبات"
              value={overview.acceptingOrders ? "مفعّل" : "متوقف"}
              valueColor={overview.acceptingOrders ? "success.main" : "error.main"}
              icon={<ActiveIcon color={overview.acceptingOrders ? "success" : "error"} />}
            />
            <KpiStatCard
              title="سجلات التدقيق"
              value={overview.auditEntries.length}
              icon={<SecurityIcon color="primary" />}
            />
          </KpiGrid>

          <OrderBoard
            orders={older.orders}
            couriers={overview.couriers}
            canAssign
            onOpen={(id) => setSelectedOrder(older.orders.find((o) => o.orderId === id) ?? null)}
            onChanged={() => loadOverview(true)}
            onStage={(id) => setStageOrder(older.orders.find((o) => o.orderId === id) ?? null)}
            footer={<LoadOlderButton {...older} />}
          />
          <StageUpdateDialog order={stageOrder} onClose={() => setStageOrder(null)} onDone={() => loadOverview(true)} />
        </Stack>
      )}

      {overview && tab === "entities" && (
        <Grid2 container spacing={3}>
          {/* Add & Manage Couriers */}
          <Grid2 size={{ xs: 12, lg: 6 }}>
            <Card sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 3 }}>
                <Typography variant="h6" fontWeight={700} gutterBottom>
                  إضافة وتفعيل وحظر السائقين
                </Typography>
                <Stack spacing={1.5} sx={{ mb: 3 }}>
                  <Stack direction="row" spacing={1.5}>
                    <TextField
                      fullWidth
                      size="small"
                      label="اسم السائق"
                      value={newCourierName}
                      onChange={(e) => setNewCourierName(e.target.value)}
                    />
                    <TextField
                      fullWidth
                      size="small"
                      label="رقم الجوال"
                      value={newCourierPhone}
                      onChange={(e) => setNewCourierPhone(e.target.value)}
                    />
                    <TextField
                      fullWidth
                      size="small"
                      type="password"
                      autoComplete="new-password"
                      label="كلمة المرور (8 أحرف على الأقل)"
                      value={newCourierPassword}
                      onChange={(e) => setNewCourierPassword(e.target.value)}
                    />
                  </Stack>
                  <Stack direction="row" spacing={1.5}>
                    <TextField
                      fullWidth
                      size="small"
                      label="منطقة التغطية"
                      value={newCourierZone}
                      onChange={(e) => setNewCourierZone(e.target.value)}
                    />
                    <FormControl fullWidth size="small">
                      <InputLabel>المركبة</InputLabel>
                      <Select
                        label="المركبة"
                        value={newCourierVehicle}
                        onChange={(e) => setNewCourierVehicle(e.target.value)}
                      >
                        <MenuItem value="BICYCLE">دراجة</MenuItem>
                        <MenuItem value="CAR">سيارة</MenuItem>
                        <MenuItem value="VAN">فان</MenuItem>
                        <MenuItem value="PICKUP_TRUCK">بيك أب</MenuItem>
                      </Select>
                    </FormControl>
                  </Stack>
                  <Stack direction="row" spacing={1.5}>
                    <TextField
                      fullWidth
                      size="small"
                      type="time"
                      label="بداية الدوام (الشفت)"
                      value={newCourierShiftStart}
                      onChange={(e) => setNewCourierShiftStart(e.target.value)}
                      slotProps={{ inputLabel: { shrink: true } }}
                    />
                    <TextField
                      fullWidth
                      size="small"
                      type="time"
                      label="نهاية الدوام (الشفت)"
                      value={newCourierShiftEnd}
                      onChange={(e) => setNewCourierShiftEnd(e.target.value)}
                      slotProps={{ inputLabel: { shrink: true } }}
                    />
                  </Stack>
                  <Button
                    variant="contained"
                    onClick={() => {
                      void (async () => {
                        const r = await fetch("/api/admin/couriers", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            name: newCourierName,
                            phone: newCourierPhone,
                            password: newCourierPassword,
                            zone: newCourierZone,
                            vehicleType: newCourierVehicle,
                            shiftStart: newCourierShiftStart,
                            shiftEnd: newCourierShiftEnd,
                          }),
                        });
                        const d = await r.json();
                        if (!d.ok) {
                          setFeedback({ severity: "error", text: d.messageAr ?? "تعذر إضافة السائق" });
                          return;
                        }
                        setNewCourierName("");
                        setNewCourierPhone("");
                        setNewCourierPassword("");
                        setFeedback({ severity: "success", text: "تمت إضافة السائق في قاعدة البيانات" });
                        await loadOverview();
                      })();
                    }}
                  >
                    إضافة سائق جديد
                  </Button>
                </Stack>

                <Stack spacing={1.25}>
                  {overview.couriers.map((c) => {
                    const edit = shiftEdits[c.courierId] ?? {
                      start: c.shiftStart ?? "08:00",
                      end: c.shiftEnd ?? "16:00",
                    };
                    return (
                      <Box
                        key={c.courierId}
                        sx={{
                          border: "1px solid #E2E8F0",
                          borderRadius: 2,
                          p: 1.5,
                        }}
                      >
                        <Stack
                          direction="row"
                          justifyContent="space-between"
                          alignItems="center"
                          sx={{ mb: 1 }}
                        >
                          <Box>
                            <Typography fontWeight={700}>{c.name}</Typography>
                            <Typography variant="caption" color="text.secondary">
                              {c.phone || ""} · {c.zone} · {c.vehicleType || "CAR"}{c.vehicleName ? ` · ${c.vehicleName}` : ""}
                            </Typography>
                          </Box>
                          <Button
                            size="small"
                            variant="outlined"
                            color={c.isActive !== false ? "error" : "primary"}
                            onClick={() => {
                              void (async () => {
                                await fetch(`/api/admin/couriers/${c.courierId}/active`, {
                                  method: "PATCH",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ isActive: c.isActive === false }),
                                });
                                await loadOverview();
                              })();
                            }}
                          >
                            {c.isActive !== false ? "حظر" : "تفعيل"}
                          </Button>
                        </Stack>
                        <Stack direction="row" spacing={1} alignItems="center">
                          <TextField
                            size="small"
                            type="time"
                            label="من"
                            value={edit.start}
                            onChange={(e) =>
                              setShiftEdits((prev) => ({
                                ...prev,
                                [c.courierId]: { ...edit, start: e.target.value },
                              }))
                            }
                            slotProps={{ inputLabel: { shrink: true } }}
                            sx={{ width: 130 }}
                          />
                          <TextField
                            size="small"
                            type="time"
                            label="إلى"
                            value={edit.end}
                            onChange={(e) =>
                              setShiftEdits((prev) => ({
                                ...prev,
                                [c.courierId]: { ...edit, end: e.target.value },
                              }))
                            }
                            slotProps={{ inputLabel: { shrink: true } }}
                            sx={{ width: 130 }}
                          />
                          <Button
                            size="small"
                            variant="contained"
                            onClick={() => {
                              void (async () => {
                                const res = await fetch(`/api/admin/couriers/${c.courierId}/shift`, {
                                  method: "PATCH",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ shiftStart: edit.start, shiftEnd: edit.end }),
                                });
                                const data = await res.json();
                                if (data.ok) {
                                  setFeedback({ severity: "success", text: `تم تحديث شفت ${c.name}` });
                                  await loadOverview();
                                }
                              })();
                            }}
                          >
                            حفظ الدوام
                          </Button>
                        </Stack>
                      </Box>
                    );
                  })}
                </Stack>
              </CardContent>
            </Card>
          </Grid2>

          {/* Add & Manage Merchants */}
          <Grid2 size={{ xs: 12, lg: 6 }}>
            <Card sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 3 }}>
                <Typography variant="h6" fontWeight={700} gutterBottom>
                  إضافة وتفعيل وحظر المتاجر
                </Typography>
                <Stack spacing={1.5} sx={{ mb: 3 }}>
                  <Stack direction="row" spacing={1.5}>
                    <TextField
                      fullWidth
                      size="small"
                      label="اسم المتجر"
                      value={newMerchantName}
                      onChange={(e) => setNewMerchantName(e.target.value)}
                    />
                    <TextField
                      fullWidth
                      size="small"
                      label="البريد الإلكتروني"
                      value={newMerchantEmail}
                      onChange={(e) => setNewMerchantEmail(e.target.value)}
                    />
                    <TextField
                      fullWidth
                      size="small"
                      type="password"
                      autoComplete="new-password"
                      label="كلمة المرور (8 أحرف على الأقل)"
                      value={newMerchantPassword}
                      onChange={(e) => setNewMerchantPassword(e.target.value)}
                    />
                  </Stack>
                  <Button
                    variant="contained"
                    onClick={() => {
                      void (async () => {
                        const r = await fetch("/api/admin/merchants", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            name: newMerchantName,
                            email: newMerchantEmail,
                            password: newMerchantPassword,
                                                      }),
                        });
                        const d = await r.json();
                        if (!d.ok) {
                          setFeedback({ severity: "error", text: d.messageAr ?? "تعذر إضافة المتجر" });
                          return;
                        }
                        setNewMerchantName("");
                        setNewMerchantEmail("");
                        setNewMerchantPassword("");
                        setFeedback({ severity: "success", text: "تمت إضافة المتجر واتفاقيته" });
                        await loadOverview();
                      })();
                    }}
                  >
                    إضافة متجر جديد
                  </Button>
                </Stack>

                <Stack spacing={1.25}>
                  {(overview.merchants ?? []).map((m) => (
                    <Box
                      key={m.merchantId}
                      sx={{
                        border: "1px solid #E2E8F0",
                        borderRadius: 2,
                        p: 1.5,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <Box>
                        <Stack direction="row" spacing={1} alignItems="center">
                          <Typography fontWeight={700}>{m.name}</Typography>
                          {m.approvalStatus === "PENDING" && <Chip size="small" color="warning" label="بانتظار الموافقة" />}
                          {m.approvalStatus === "REJECTED" && <Chip size="small" color="error" label="مرفوض" />}
                        </Stack>
                        <Typography variant="caption" color="text.secondary" display="block">
                          {m.email} · {m.orderCount} طلبات
                        </Typography>
                        <TextField
                          select
                          size="small"
                          label="نوع التسوية"
                          value={m.settlementMode ?? "DELIVERY_ONLY"}
                          sx={{ mt: 1, minWidth: 230 }}
                          onChange={(e) => {
                            void (async () => {
                              await fetch(`/api/admin/merchants/${m.merchantId}/settlement-mode`, {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ mode: e.target.value }),
                              });
                              await loadOverview();
                            })();
                          }}
                        >
                          <MenuItem value="DELIVERY_ONLY">يدفع التوصيل فقط</MenuItem>
                          <MenuItem value="PARCEL_AND_DELIVERY">نحصّل الطرد والتوصيل</MenuItem>
                        </TextField>
                      </Box>
                      {m.approvalStatus === "PENDING" ? (
                        <Stack direction="row" spacing={1}>
                          {[true, false].map((approve) => (
                            <Button
                              key={String(approve)}
                              size="small"
                              variant={approve ? "contained" : "outlined"}
                              color={approve ? "success" : "error"}
                              onClick={() => {
                                void (async () => {
                                  await fetch(`/api/admin/merchants/${m.merchantId}/approval`, {
                                    method: "PATCH",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({ approve }),
                                  });
                                  await loadOverview();
                                })();
                              }}
                            >
                              {approve ? "قبول" : "رفض"}
                            </Button>
                          ))}
                        </Stack>
                      ) : (
                      <Button
                        size="small"
                        variant="outlined"
                        color={m.isActive ? "error" : "primary"}
                        onClick={() => {
                          void (async () => {
                            await fetch(`/api/admin/merchants/${m.merchantId}/active`, {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ isActive: !m.isActive }),
                            });
                            await loadOverview();
                          })();
                        }}
                      >
                        {m.isActive ? "حظر" : "تفعيل"}
                      </Button>
                      )}
                    </Box>
                  ))}
                </Stack>
              </CardContent>
            </Card>
          </Grid2>
        </Grid2>
      )}

      {overview && tab === "finance" && (() => {
        const financeOrders = older.orders.filter((o) => {
          if (o.status === "CANCELLED") return false;
          if (financePeriod === "ALL" || !o.createdAt) return true;
          const iso = new Date(o.createdAt).toISOString();
          return financePeriod === "MONTH" ? iso.startsWith(financeMonth) : iso.startsWith(financeYear);
        });
        const filteredRevenue = Math.round(financeOrders.reduce((s, o) => s + (o.quote?.feeAmount ?? 0), 0) * 100) / 100;
        const filteredCourierDues =
          Math.round(
            financeOrders.reduce((s, o) => {
              const totalFee = o.quote?.feeAmount ?? 0;
              return s + (o.courierDue ?? o.driverFee ?? Math.round(totalFee * ((overview.driverCommissionPct ?? 75) / 100) * 100) / 100);
            }, 0) * 100,
          ) / 100;
        const filteredPlatformNet = Math.round((filteredRevenue - filteredCourierDues) * 100) / 100;
        const deliveredCnt = financeOrders.filter((o) => o.status === "DELIVERED").length;
        const filteredRate = financeOrders.length > 0 ? Math.round((deliveredCnt / financeOrders.length) * 100) : 100;

        const exportFinanceExcel = () => {
          const headers = ["رقم التتبع", "الوصف", "المندوب", "الحالة", "الأجرة الكلية", "استحقاق المندوب", "صافي المنصة", "التاريخ"];
          const rows = financeOrders.map((ord) => {
            const totalFee = ord.quote?.feeAmount ?? 0;
            const cDue = ord.courierDue ?? ord.driverFee ?? Math.round(totalFee * ((overview.driverCommissionPct ?? 75) / 100) * 100) / 100;
            const pNet = ord.platformNet ?? Math.round((totalFee - cDue) * 100) / 100;
            return [
              ord.trackingNumber,
              (ord.parcelBrief || "طرد").replace(/"/g, '""'),
              (ord.assignedCourierName || "—").replace(/"/g, '""'),
              ord.status,
              totalFee,
              cDue,
              pNet,
              ord.createdAt ? new Date(ord.createdAt).toLocaleDateString("ar-PS") : "",
            ]
              .map((v) => `"${v}"`)
              .join(",");
          });
          const csv = "\uFEFF" + [headers.join(","), ...rows].join("\n");
          const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `batka-finance-${financePeriod === "MONTH" ? financeMonth : financePeriod === "YEAR" ? financeYear : "all"}.csv`;
          a.click();
          URL.revokeObjectURL(url);
        };

        const exportFinancePdf = () => {
          const win = window.open("", "_blank", "width=900,height=700");
          if (!win) return;
          const periodLabel =
            financePeriod === "MONTH" ? `شهر ${financeMonth}` : financePeriod === "YEAR" ? `سنة ${financeYear}` : "كل الفترات";
          const rowsHtml = financeOrders
            .map((ord) => {
              const totalFee = ord.quote?.feeAmount ?? 0;
              const cDue = ord.courierDue ?? ord.driverFee ?? Math.round(totalFee * ((overview.driverCommissionPct ?? 75) / 100) * 100) / 100;
              const pNet = ord.platformNet ?? Math.round((totalFee - cDue) * 100) / 100;
              return `<tr><td>${ord.trackingNumber}</td><td>${ord.parcelBrief || "طرد"}</td><td>${ord.assignedCourierName || "—"}</td><td>${ord.status}</td><td>${totalFee} ₪</td><td>${cDue} ₪</td><td>${pNet} ₪</td></tr>`;
            })
            .join("");
          win.document.write(
            `<html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>التقرير المالي - بتكه</title><style>body{font-family:Arial,sans-serif;padding:24px}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #cbd5e1;padding:8px;text-align:right;font-size:13px}th{background:#f1f5f9}.kpis{display:flex;gap:16px;margin:12px 0}.kpi{border:1px solid #cbd5e1;padding:10px 14px;border-radius:8px}</style></head><body><h2>التقرير المالي — منصة بتكه (${periodLabel})</h2><div class="kpis"><div class="kpi">الإيرادات: <b>${filteredRevenue} ₪</b></div><div class="kpi">صافي المنصة: <b>${filteredPlatformNet} ₪</b></div><div class="kpi">استحقاقات المناديب: <b>${filteredCourierDues} ₪</b></div><div class="kpi">نسبة التسليم: <b>${filteredRate}%</b></div></div><table><thead><tr><th>رقم التتبع</th><th>الطرد</th><th>المندوب</th><th>الحالة</th><th>الأجرة</th><th>للمندوب</th><th>للمنصة</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`,
          );
          win.document.close();
          win.focus();
          win.print();
        };

        return (
        <Stack spacing={3}>
          <RefundsPanel />

          {/* Monthly & Yearly Filter + Excel / PDF Export */}
          <Card sx={{ borderRadius: 2 }}>
            <CardContent sx={{ p: 2.5 }}>
              <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} justifyContent="space-between" alignItems={{ md: "center" }}>
                <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
                  <ToggleButtonGroup
                    size="small"
                    exclusive
                    value={financePeriod}
                    onChange={(_, v: "ALL" | "MONTH" | "YEAR" | null) => v && setFinancePeriod(v)}
                  >
                    <ToggleButton value="MONTH">شهري</ToggleButton>
                    <ToggleButton value="YEAR">سنوي</ToggleButton>
                    <ToggleButton value="ALL">الكل</ToggleButton>
                  </ToggleButtonGroup>
                  {financePeriod === "MONTH" && (
                    <TextField
                      size="small"
                      type="month"
                      label="الشهر"
                      InputLabelProps={{ shrink: true }}
                      value={financeMonth}
                      onChange={(e) => e.target.value && setFinanceMonth(e.target.value)}
                    />
                  )}
                  {financePeriod === "YEAR" && (
                    <TextField
                      size="small"
                      type="number"
                      label="السنة"
                      value={financeYear}
                      onChange={(e) => setFinanceYear(e.target.value)}
                      sx={{ width: 120 }}
                    />
                  )}
                </Stack>
                <Stack direction="row" spacing={1}>
                  <Button variant="outlined" size="small" onClick={exportFinanceExcel}>
                    تصدير Excel
                  </Button>
                  <Button variant="contained" size="small" onClick={exportFinancePdf}>
                    تصدير PDF
                  </Button>
                </Stack>
              </Stack>
            </CardContent>
          </Card>

          {/* Standardized Financial KPIs */}
          <KpiGrid columns={{ xs: 2, md: 4 }}>
            <KpiStatCard
              title="إجمالي إيرادات التوصيل"
              value={financePeriod === "ALL" ? (overview.kpis?.totalRevenue ?? filteredRevenue) : filteredRevenue}
              unit="₪"
              valueColor="primary.main"
              icon={<WalletIcon color="primary" />}
            />
            <KpiStatCard
              title="صافي عائد المنصة"
              value={financePeriod === "ALL" ? (overview.kpis?.platformCommission ?? filteredPlatformNet) : filteredPlatformNet}
              unit="₪"
              valueColor="success.main"
              icon={<PriceChangeIcon color="success" />}
            />
            <KpiStatCard
              title="استحقاقات المناديب"
              value={financePeriod === "ALL" ? (overview.kpis?.totalCourierDues ?? filteredCourierDues) : filteredCourierDues}
              unit="₪"
              valueColor="warning.main"
              icon={<EntitiesIcon color="warning" />}
            />
            <KpiStatCard
              title="نسبة التسليم الناجح"
              value={`${financePeriod === "ALL" ? (overview.kpis?.deliveryRate ?? filteredRate) : filteredRate}%`}
              valueColor="success.main"
              icon={<ActiveIcon color="success" />}
            />
          </KpiGrid>

          {/* Per-Order Financial Return Breakdown */}
          <Card sx={{ borderRadius: 2 }}>
            <CardContent sx={{ p: 3 }}>
              <Typography variant="h6" fontWeight={700} gutterBottom>
                العائد المالي من كل عملية توصيل
              </Typography>
              <TableContainer>
                <Table sx={{ minWidth: 720 }}>
                  <colgroup>
                    <col style={{ width: "24%" }} />
                    <col style={{ width: "16%" }} />
                    <col style={{ width: "15%" }} />
                    <col style={{ width: "15%" }} />
                    <col style={{ width: "15%" }} />
                    <col style={{ width: "15%" }} />
                  </colgroup>
                  <TableHead>
                    <TableRow>
                      <TableCell>الطلب / الطرد</TableCell>
                      <TableCell>المندوب</TableCell>
                      <TableCell>الحالة</TableCell>
                      <TableCell>أجرة التوصيل الكلية</TableCell>
                      <TableCell>استحقاق المندوب</TableCell>
                      <TableCell align="left">صافي عائد المنصة</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {financeOrders
                      .map((ord) => {
                        const totalFee = ord.quote?.feeAmount ?? 0;
                        const courierDue =
                          ord.courierDue ??
                          ord.driverFee ??
                          Math.round(totalFee * ((overview.driverCommissionPct ?? 75) / 100) * 100) / 100;
                        const platformNet = ord.platformNet ?? Math.round((totalFee - courierDue) * 100) / 100;
                        const statusLabels: Record<
                          string,
                          { label: string; color: "default" | "primary" | "success" | "warning" | "error" }
                        > = {
                          CREATED: { label: "جديد", color: "default" },
                          AWAITING_COURIER_ASSIGNMENT: { label: "بانتظار المندوب", color: "warning" },
                          COURIER_ASSIGNED: { label: "تم تعيين مندوب", color: "primary" },
                          PARCEL_PICKED_UP: { label: "تم الاستلام", color: "primary" },
                          PICKED_UP: { label: "تم الاستلام", color: "primary" },
                          OUT_FOR_DELIVERY: { label: "في الطريق", color: "primary" },
                          DELIVERED: { label: "تم التسليم", color: "success" },
                          DELIVERY_FAILED: { label: "تعذر التسليم", color: "error" },
                          RETURNED_TO_SENDER: { label: "مرتجع", color: "error" },
                        };
                        const st = statusLabels[ord.status] ?? { label: ord.status, color: "default" as const };
                        return (
                          <TableRow
                            key={ord.orderId}
                            hover
                            sx={ord.status === "DELIVERED" ? { bgcolor: "#ECFDF5", "&:hover": { bgcolor: "#D1FAE5" } } : undefined}
                          >
                            <TableCell>
                              <Typography variant="body2" fontWeight={700}>
                                {ord.parcelBrief || "طرد"}
                              </Typography>
                              <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: "tabular-nums" }}>
                                {ord.trackingNumber}
                              </Typography>
                            </TableCell>
                            <TableCell>{ord.assignedCourierName || "—"}</TableCell>
                            <TableCell>
                              <Chip size="small" label={st.label} color={st.color} />
                            </TableCell>
                            <TableCell>
                              <CurrencyText amount={totalFee} />
                            </TableCell>
                            <TableCell>
                              <CurrencyText amount={courierDue} color="warning.main" />
                            </TableCell>
                            <TableCell align="left">
                              <CurrencyText
                                amount={platformNet}
                                color={platformNet >= 0 ? "success.main" : "error.main"}
                              />
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    {financeOrders.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={6} align="center" sx={{ py: 4, color: "text.secondary" }}>
                          لا توجد عمليات توصيل مسجلة في هذه الفترة.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
              <LoadOlderButton {...older} />
            </CardContent>
          </Card>

          {/* Driver payout approvals */}
          <Card sx={{ borderRadius: 2 }}>
            <CardContent sx={{ p: 3 }}>
              <Typography variant="h6" fontWeight={700} gutterBottom>
                استحقاقات المناديب
              </Typography>
              <TableContainer>
                <Table sx={{ minWidth: 720 }}>
                  <colgroup>
                    <col style={{ width: "28%" }} />
                    <col style={{ width: "18%" }} />
                    <col style={{ width: "24%" }} />
                    <col style={{ width: "30%" }} />
                  </colgroup>
                  <TableHead>
                    <TableRow>
                      <TableCell>المندوب</TableCell>
                      <TableCell>توصيلات مكتملة</TableCell>
                      <TableCell>استحقاقات المندوب</TableCell>
                      <TableCell align="left">إجراءات التسوية والصرف</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {overview.couriers.map((c) => (
                      <TableRow key={c.courierId} hover>
                        <TableCell>
                          <Typography fontWeight={700}>{c.name}</Typography>
                          {(c.bankName || c.bankAccountNumber || c.walletNumber) && (
                            <Typography variant="caption" color="text.secondary" display="block">
                              {[c.bankName, c.bankAccountNumber, c.walletNumber].filter(Boolean).join(" · ")}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell>{c.deliveredCount ?? 0}</TableCell>
                        <TableCell>
                          <CurrencyText amount={c.balanceDue ?? 0} color="primary.main" />
                          <Typography variant="caption" display="block" color="text.secondary">
                            المدفوع: {c.paidTotal ?? 0} ₪ من {c.earningsBalance ?? 0} ₪
                          </Typography>
                          {(c.deductedTotal ?? 0) > 0 && (
                            <Typography variant="caption" display="block" color="error">
                              بعد خصم {c.deductedTotal} ₪ (كسر/فقدان)
                            </Typography>
                          )}
                        </TableCell>
                        <TableActionsCell align="left">
                          <Button
                            size="small"
                            variant="contained"
                            onClick={() =>
                              setPayoutTarget({
                                partyType: "COURIER",
                                partyId: c.courierId,
                                name: c.name,
                                balanceDue: c.balanceDue ?? 0,
                                bankName: c.bankName,
                                bankAccountNumber: c.bankAccountNumber,
                                walletNumber: c.walletNumber,
                              })
                            }
                          >
                            تسجيل دفعة وإشعار تسديد
                          </Button>
                        </TableActionsCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>

          {/* Merchant Settlements */}
          <Card sx={{ borderRadius: 2 }}>
            <CardContent sx={{ p: 3 }}>
              <Typography variant="h6" fontWeight={700} gutterBottom>
                تسوية مستحقات المتاجر
              </Typography>
              <TableContainer>
                <Table sx={{ minWidth: 620 }}>
                  <colgroup>
                    <col style={{ width: "26%" }} />
                    <col style={{ width: "12%" }} />
                    <col style={{ width: "22%" }} />
                    <col style={{ width: "26%" }} />
                    <col style={{ width: "14%" }} />
                  </colgroup>
                  <TableHead>
                    <TableRow>
                      <TableCell>المتجر</TableCell>
                      <TableCell>عدد الطلبات</TableCell>
                      <TableCell>قيمة الطرود المسلّمة</TableCell>
                      <TableCell>المتبقي المستحق</TableCell>
                      <TableCell align="left">تسوية</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(overview.merchants ?? []).map((m) => (
                      <TableRow key={m.merchantId} hover>
                        <TableCell sx={{ fontWeight: 700 }}>{m.name}</TableCell>
                        <TableCell>{m.orderCount}</TableCell>
                        <TableCell>
                          <CurrencyText amount={m.parcelTotal ?? 0} />
                          <Typography variant="caption" display="block" color="text.secondary">
                            {m.settlementMode === "PARCEL_AND_DELIVERY" ? "نحصّلها نيابة عنه" : "يحصّلها المتجر بنفسه"}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <CurrencyText amount={m.balanceDue ?? 0} />
                          <Typography variant="caption" display="block" color="text.secondary">
                            {m.settlementMode === "PARCEL_AND_DELIVERY"
                              ? `صافي المتجر: الطرود ${m.parcelTotal ?? 0} ₪ − الرسوم غير المسددة · `
                              : "رسوم توصيل على المتجر · "}
                            المدفوع: {m.paidTotal ?? 0} ₪ · كل الرسوم: {m.totalFees} ₪
                          </Typography>
                        </TableCell>
                        <TableActionsCell align="left">
                          <Button
                            size="small"
                            variant="contained"
                            onClick={() => setPayoutTarget({ partyType: "MERCHANT", partyId: m.merchantId, name: m.name, balanceDue: m.balanceDue ?? 0 })}
                          >
                            تسجيل دفعة
                          </Button>
                        </TableActionsCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>

          {/* Admin-Managed Electronic Payment & Fee Summary Settings */}
          <Card sx={{ borderRadius: 2 }}>
            <CardContent sx={{ p: 3 }}>
              <Typography variant="h6" fontWeight={700} gutterBottom>
                إعدادات الدفع الإلكتروني وملخص الرسوم (تظهر للعميل)
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
                يتم إدارة كافة بيانات الحسابات البنكية والمحافظ الإلكترونية والملاحظات المالية من هنا وتظهر فوراً في شاشة الدفع للزبون.
              </Typography>
              <Grid2 container spacing={2} sx={{ mb: 2.5 }}>
                <Grid2 size={{ xs: 12 }}>
                  <TextField
                    fullWidth
                    label="الجهة المستفيدة"
                    value={paymentBeneficiary}
                    onChange={(e) => setPaymentBeneficiary(e.target.value)}
                  />
                </Grid2>
                <Grid2 size={{ xs: 12, md: 6 }}>
                  <Stack spacing={1.5} sx={{ p: 2, border: "1px solid #E2E8F0", borderRadius: 2 }}>
                    <FormControlLabel
                      control={
                        <Switch
                          checked={bankTransferEnabled}
                          onChange={(e) => setBankTransferEnabled(e.target.checked)}
                        />
                      }
                      label="تفعيل التحويل البنكي"
                    />
                    <TextField
                      fullWidth
                      size="small"
                      label="اسم البنك / نوع الحساب"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                    />
                    <TextField
                      fullWidth
                      size="small"
                      label="رقم الحساب / IBAN"
                      value={bankAccountNumber}
                      onChange={(e) => setBankAccountNumber(e.target.value)}
                    />
                  </Stack>
                </Grid2>
                <Grid2 size={{ xs: 12, md: 6 }}>
                  <Stack spacing={1.5} sx={{ p: 2, border: "1px solid #E2E8F0", borderRadius: 2 }}>
                    <FormControlLabel
                      control={
                        <Switch
                          checked={eWalletEnabled}
                          onChange={(e) => setEWalletEnabled(e.target.checked)}
                        />
                      }
                      label="تفعيل المحفظة الإلكترونية"
                    />
                    <TextField
                      fullWidth
                      size="small"
                      label="اسم المحفظة الإلكترونية"
                      value={walletName}
                      onChange={(e) => setWalletName(e.target.value)}
                    />
                    <TextField
                      fullWidth
                      size="small"
                      label="رقم المحفظة"
                      value={walletNumber}
                      onChange={(e) => setWalletNumber(e.target.value)}
                    />
                  </Stack>
                </Grid2>
                <Grid2 size={{ xs: 12, md: 6 }}>
                  <TextField
                    fullWidth
                    label="رقم الدعم الفني لبتكه (يظهر للزبون والمندوب عند الإلغاء)"
                    value={supportPhone}
                    onChange={(e) => setSupportPhone(e.target.value)}
                    inputProps={{ dir: "ltr" }}
                  />
                </Grid2>
                <Grid2 size={{ xs: 12 }}>
                  <TextField
                    fullWidth
                    label="ملاحظة ملخص الرسوم والدفع للعميل"
                    value={paymentNoteAr}
                    onChange={(e) => setPaymentNoteAr(e.target.value)}
                  />
                </Grid2>
              </Grid2>
              <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" sx={{ mb: 2 }}>
                {paymentQr && (
                  <Box component="img" src={paymentQr} alt="رمز QR للدفع" sx={{ width: 96, height: 96, objectFit: "contain", border: "1px solid #E2E8F0", borderRadius: 2 }} />
                )}
                <Button component="label" variant="outlined">
                  {paymentQr ? "تغيير صورة QR" : "رفع صورة QR للدفع"}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      void readReceiptFileAsDataUrl(file)
                        .then(setPaymentQr)
                        .catch(() => setFeedback({ severity: "error", text: "يرجى اختيار صورة صالحة" }));
                    }}
                  />
                </Button>
                {paymentQr && (
                  <Button color="error" onClick={() => setPaymentQr("")}>
                    إزالة
                  </Button>
                )}
                <Typography variant="caption" color="text.secondary">
                  تظهر للزبون عند الدفع بعد الضغط على «حفظ». بدونها لا يظهر أي رمز.
                </Typography>
              </Stack>
              <Button variant="contained" color="primary" onClick={() => void savePaymentSettings()}>
                حفظ إعدادات الدفع الإلكتروني
              </Button>
            </CardContent>
          </Card>
        </Stack>
        );
      })()}

      {overview && tab === "pricing" && (
        <Grid2 container spacing={3}>
          <Grid2 size={{ xs: 12, md: 7 }}>
            <Card sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 3 }}>
                <Typography variant="h6" fontWeight={700} gutterBottom>
                  التعرفة الأساسية وعمولة السائق
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                  تُطبق التعرفة الأساسية عندما لا يوجد سعر للحي أو للمسار.
                </Typography>
                <Grid2 container spacing={2} sx={{ mb: 3 }}>
                  <Grid2 size={{ xs: 12, sm: 6 }}>
                    <TextField
                      fullWidth
                      type="number"
                      label="التعرفة الأساسية (₪)"
                      value={baseFee}
                      onChange={(e) => setBaseFee(Number(e.target.value))}
                    />
                  </Grid2>
                  <Grid2 size={{ xs: 12, sm: 6 }}>
                    <TextField
                      fullWidth
                      type="number"
                      label="نسبة عمولة السائق (%)"
                      value={driverCommissionPct}
                      onChange={(e) => setDriverCommissionPct(Number(e.target.value))}
                    />
                  </Grid2>
                  <Grid2 size={{ xs: 12, sm: 6 }}>
                    <TextField
                      fullWidth
                      disabled
                      label="نسبة عمولة المنصة (%)"
                      value={100 - driverCommissionPct}
                    />
                  </Grid2>
                </Grid2>
                <Button variant="contained" color="primary" onClick={() => void savePricing()} sx={{ mb: 3 }}>
                  حفظ قواعد التسعير والعمولات
                </Button>

                <Typography variant="subtitle1" fontWeight={700} gutterBottom>
                  مناطق التغطية النشطة
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1.5 }}>
                  {(overview.serviceZones ?? []).map((z) => (
                    <Chip
                      key={z.id}
                      label={`${z.name} · ${governorateLabel(z.governorate)}`}
                      color="primary"
                      variant="outlined"
                      onDelete={() =>
                        showConfirm({
                          title: "حذف المنطقة",
                          message: `هل تريد حذف منطقة ${z.name}؟`,
                          confirmLabel: "نعم، حذف",
                          destructive: true,
                          onConfirm: async () => {
                            await fetch(`/api/admin/zones/${z.id}`, { method: "DELETE" });
                            await loadOverview();
                          },
                        })
                      }
                    />
                  ))}
                </Stack>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  <TextField
                    size="small"
                    placeholder="اسم الحي أو المنطقة..."
                    value={newZoneInput}
                    onChange={(e) => setNewZoneInput(e.target.value)}
                  />
                  <TextField
                    select
                    size="small"
                    label="المحافظة"
                    value={newZoneGovernorate}
                    onChange={(e) => setNewZoneGovernorate(e.target.value)}
                    sx={{ minWidth: 140 }}
                  >
                    {["NORTH_GAZA", "GAZA", "MIDDLE_AREA", "KHAN_YUNIS", "RAFAH"].map((g) => (
                      <MenuItem key={g} value={g}>
                        {governorateLabel(g)}
                      </MenuItem>
                    ))}
                  </TextField>
                  <Button
                    variant="outlined"
                    onClick={() => {
                      void (async () => {
                        const r = await fetch("/api/admin/zones", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ name: newZoneInput.trim(), governorate: newZoneGovernorate }),
                        });
                        const d = await r.json();
                        showToast(d.ok ? "تمت إضافة المنطقة" : (d.messageAr ?? "تعذر إضافة المنطقة"), d.ok ? "success" : "error");
                        if (d.ok) setNewZoneInput("");
                        await loadOverview();
                      })();
                    }}
                  >
                    إضافة منطقة
                  </Button>
                </Stack>
              </CardContent>
            </Card>
          </Grid2>

          <Grid2 size={{ xs: 12, md: 5 }}>
            <Card sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 3 }}>
                <Typography variant="h6" fontWeight={700} gutterBottom>
                  حالة استقبال الطلبات والإيقاف المجدول
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  تحديد وقت معين يتوقف فيه استقبال الطلبات من المتاجر والزبائن، أو الإيقاف اليدوي الفوري.
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
                  <Chip
                    label={
                      overview.currentlyAcceptingOrders === false
                        ? "لا يستقبل طلبات حالياً"
                        : "يستقبل الطلبات حالياً"
                    }
                    color={overview.currentlyAcceptingOrders === false ? "error" : "success"}
                  />
                  {overview.blackoutEnabled && (
                    <Chip
                      label={`إيقاف يومي: ${overview.blackoutStart} - ${overview.blackoutEnd}`}
                      color="warning"
                      variant="outlined"
                    />
                  )}
                </Stack>
                <Stack spacing={1.75}>
                  <Button variant="outlined" fullWidth onClick={() => void toggleIntake()}>
                    {overview.acceptingOrders
                      ? "إيقاف استقبال الطلبات يدوياً الآن"
                      : "إعادة فتح استقبال الطلبات يدوياً"}
                  </Button>
                  <FormControlLabel
                    control={
                      <Switch
                        checked={blackoutEnabled}
                        onChange={(e) => setBlackoutEnabled(e.target.checked)}
                      />
                    }
                    label="تفعيل فترة إيقاف يومية محددة (للمتاجر والزبائن)"
                  />
                  <Stack direction="row" spacing={1.5}>
                    <TextField
                      fullWidth
                      size="small"
                      type="time"
                      label="من الساعة"
                      value={blackoutStart}
                      onChange={(e) => setBlackoutStart(e.target.value)}
                      InputLabelProps={{ shrink: true }}
                    />
                    <TextField
                      fullWidth
                      size="small"
                      type="time"
                      label="إلى الساعة"
                      value={blackoutEnd}
                      onChange={(e) => setBlackoutEnd(e.target.value)}
                      InputLabelProps={{ shrink: true }}
                    />
                  </Stack>
                  <TextField
                    fullWidth
                    size="small"
                    label="رسالة التوقف للزبائن والمتاجر"
                    value={intakePauseMessage}
                    onChange={(e) => setIntakePauseMessage(e.target.value)}
                  />
                  <Button variant="contained" color="primary" onClick={() => void saveIntakeSchedule()}>
                    حفظ جدول إيقاف الطلبات
                  </Button>
                </Stack>
              </CardContent>
            </Card>
          </Grid2>

          <Grid2 size={{ xs: 12 }}>
            <Card sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 3 }}>
                <Typography variant="h6" fontWeight={700} gutterBottom>
                  تسعير التوصيل الثابت بين المناطق (Admin)
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  تحديد وتحديث أسعار التوصيل الثابتة بين مناطق التغطية المعتمدة.
                </Typography>
                <Typography variant="subtitle2" fontWeight={800} gutterBottom>
                  سعر التوصيل لكل حي (₪)
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
                  السعر المطبق: تسعيرة المسار أدناه إن وجدت، وإلا الأعلى بين حيّ الاستلام وحيّ التسليم، وإلا التعرفة الأساسية. اترك الحقل فارغاً للتعرفة الأساسية.
                </Typography>
                <Stack direction="row" flexWrap="wrap" useFlexGap spacing={1.5} sx={{ mb: 3 }}>
                  {(overview.serviceZones ?? []).map((z) => (
                    <TextField
                      key={`${z.id}-${z.deliveryFee ?? ""}`}
                      size="small"
                      type="number"
                      label={z.name}
                      defaultValue={z.deliveryFee ?? ""}
                      sx={{ width: 190 }}
                      onBlur={(e) => {
                        const deliveryFee = e.target.value === "" ? null : Number(e.target.value);
                        if (deliveryFee === (z.deliveryFee ?? null)) return;
                        void (async () => {
                          const r = await fetch(`/api/admin/zones/${z.id}`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ deliveryFee }),
                          });
                          const d = await r.json();
                          showToast(d.ok ? `تم حفظ سعر ${z.name}` : (d.messageAr ?? "تعذر حفظ السعر"), d.ok ? "success" : "error");
                          await loadOverview();
                        })();
                      }}
                    />
                  ))}
                </Stack>
                <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ mb: 2.5 }}>
                  <FormControl size="small" sx={{ minWidth: 160 }}>
                    <InputLabel>من منطقة</InputLabel>
                    <Select label="من منطقة" value={zoneFrom} onChange={(e) => setZoneFrom(e.target.value)}>
                      {(overview.serviceZones ?? []).map((z) => (
                        <MenuItem key={z.id} value={z.name}>
                          {z.name}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <FormControl size="small" sx={{ minWidth: 160 }}>
                    <InputLabel>إلى منطقة</InputLabel>
                    <Select label="إلى منطقة" value={zoneTo} onChange={(e) => setZoneTo(e.target.value)}>
                      {(overview.serviceZones ?? []).map((z) => (
                        <MenuItem key={z.id} value={z.name}>
                          {z.name}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <TextField
                    size="small"
                    type="number"
                    label="السعر القياسي (₪)"
                    placeholder="مثال: 10"
                    value={zoneFixedFee}
                    onChange={(e) => setZoneFixedFee(e.target.value)}
                    sx={{ width: 150 }}
                  />
                  <TextField
                    size="small"
                    type="number"
                    label="السعر السريع (₪)"
                    placeholder="اختياري"
                    value={zoneExpressFee}
                    onChange={(e) => setZoneExpressFee(e.target.value)}
                    sx={{ width: 150 }}
                  />
                  <TextField
                    size="small"
                    type="number"
                    inputProps={{ step: "0.1", min: 0 }}
                    label="المسافة التقريبية (كم)"
                    placeholder="مثال: 3.5"
                    value={zoneDistanceKm}
                    onChange={(e) => setZoneDistanceKm(e.target.value)}
                    sx={{ width: 165 }}
                  />
                  <Button
                    variant="contained"
                    onClick={() => {
                      const fixedFee = Number(zoneFixedFee);
                      if (!zoneFrom || !zoneTo || !Number.isFinite(fixedFee) || fixedFee <= 0) {
                        showToast("يرجى اختيار المنطقتين وإدخال السعر القياسي", "error");
                        return;
                      }
                      const expressFee = zoneExpressFee !== "" ? Number(zoneExpressFee) : null;
                      const distanceKm = zoneDistanceKm !== "" ? Number(zoneDistanceKm) : null;
                      void (async () => {
                        const r = await fetch("/api/admin/zone-pricing", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            fromZone: zoneFrom,
                            toZone: zoneTo,
                            fixedFee,
                            expressFee,
                            distanceKm,
                          }),
                        });
                        const d = await r.json();
                        if (d.ok) {
                          setZoneFixedFee("");
                          setZoneExpressFee("");
                          setZoneDistanceKm("");
                          setFeedback({ severity: "success", text: "تم حفظ تسعيرة المنطقة الثابتة" });
                          await loadOverview();
                        } else {
                          showToast(d.messageAr ?? "تعذر حفظ التسعيرة", "error");
                        }
                      })();
                    }}
                  >
                    حفظ التسعيرة
                  </Button>
                </Stack>

                <TableContainer>
                  <Table sx={{ minWidth: 620 }}>
                    <colgroup>
                      <col style={{ width: "36%" }} />
                      <col style={{ width: "16%" }} />
                      <col style={{ width: "16%" }} />
                      <col style={{ width: "18%" }} />
                      <col style={{ width: "14%" }} />
                    </colgroup>
                    <TableHead>
                      <TableRow>
                        <TableCell>المسار بين المنطقتين</TableCell>
                        <TableCell>القياسي (₪)</TableCell>
                        <TableCell>السريع (₪)</TableCell>
                        <TableCell>المسافة التقريبية</TableCell>
                        <TableCell align="left">حذف</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {(overview.zonePricingRules ?? []).map((rule) => (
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
                          <TableCell>
                            {rule.distanceKm != null && Number(rule.distanceKm) > 0
                              ? `${Number(rule.distanceKm)} كم`
                              : "—"}
                          </TableCell>
                          <TableActionsCell align="left">
                            <Button
                              size="small"
                              color="error"
                              onClick={() => {
                                showConfirm({
                                  title: "تأكيد حذف التسعيرة",
                                  message: `هل تريد حذف التسعيرة الثابتة لمسار ${rule.fromZone} ↔ ${rule.toZone}؟`,
                                  confirmLabel: "نعم، حذف",
                                  destructive: true,
                                  onConfirm: async () => {
                                    await fetch(`/api/admin/zone-pricing/${rule.id}`, { method: "DELETE" });
                                    showToast("تم حذف التسعيرة بنجاح", "info");
                                    await loadOverview();
                                  },
                                });
                              }}
                            >
                              حذف
                            </Button>
                          </TableActionsCell>
                        </TableRow>
                      ))}
                      {(!overview.zonePricingRules || overview.zonePricingRules.length === 0) && (
                        <TableRow>
                          <TableCell colSpan={5} align="center" sx={{ py: 3, color: "text.secondary" }}>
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

      {overview && tab === "audit" && (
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
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" color="action" />
                    </InputAdornment>
                  ),
                }}
              />
            </Stack>

            <TableContainer>
              <Table sx={{ minWidth: 640 }}>
                <colgroup>
                  <col style={{ width: "24%" }} />
                  <col style={{ width: "30%" }} />
                  <col style={{ width: "26%" }} />
                  <col style={{ width: "20%" }} />
                </colgroup>
                <TableHead>
                  <TableRow>
                    <TableCell>المنفّذ</TableCell>
                    <TableCell>العملية</TableCell>
                    <TableCell>السجل المستهدف</TableCell>
                    <TableCell align="left">الوقت</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filteredAudit.map((entry) => (
                    <TableRow key={entry.entryId} hover>
                      <TableCell>{translateAuditActor(entry.actorId)}</TableCell>
                      <TableCell sx={{ fontWeight: 600 }}>{translateAuditAction(entry.actionType)}</TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>
                        {translateAuditTarget(entry.targetEntityId)}
                      </TableCell>
                      <TableCell align="left" sx={{ whiteSpace: "nowrap" }}>
                        {new Date(entry.occurredAt).toLocaleString("ar-EG")}
                      </TableCell>
                    </TableRow>
                  ))}
                  {filteredAudit.length === 0 && (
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
      )}

      {overview && tab === "ads" && (
        <Grid2 container spacing={3}>
          <Grid2 size={{ xs: 12, md: 5 }}>
            <Card sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 3 }}>
                <Typography variant="h6" fontWeight={700} gutterBottom>
                  رفع إعلان جديد (ضغط WebP تلقائي)
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  تُضغط الصورة تلقائياً إلى صيغة WebP وتظهر في بنر الصفحة الرئيسية للزبون.
                </Typography>
                <Stack spacing={2}>
                  <TextField
                    fullWidth
                    label="عنوان الإعلان"
                    placeholder="مثال: خصم 20% على التوصيل السريع"
                    value={adTitle}
                    onChange={(e) => setAdTitle(e.target.value)}
                  />
                  <TextField
                    fullWidth
                    label="رابط عند النقر (اختياري)"
                    placeholder="https://..."
                    value={adLinkUrl}
                    onChange={(e) => setAdLinkUrl(e.target.value)}
                  />
                  <FormControl fullWidth>
                    <InputLabel>موضع الصورة (object-position)</InputLabel>
                    <Select
                      label="موضع الصورة (object-position)"
                      value={adObjectPos}
                      onChange={(e) => setAdObjectPos(e.target.value)}
                    >
                      <MenuItem value="center">المنتصف (center)</MenuItem>
                      <MenuItem value="top">الأعلى (top)</MenuItem>
                      <MenuItem value="bottom">الأسفل (bottom)</MenuItem>
                      <MenuItem value="left">اليسار (left)</MenuItem>
                      <MenuItem value="right">اليمين (right)</MenuItem>
                    </Select>
                  </FormControl>

                  <Button
                    component="label"
                    variant="outlined"
                    startIcon={<UploadIcon />}
                    sx={{ py: 1.25 }}
                  >
                    اختيار صورة (تتحول تلقائياً إلى WebP)
                    <input
                      type="file"
                      hidden
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        void compressImageToWebP(file)
                          .then((webp) => {
                            setAdWebpData(webp);
                            setAdSizeKb(Math.round((webp.length * 3) / 4 / 1024));
                          })
                          .catch(() => {
                            setFeedback({ severity: "error", text: "تعذر معالجة الصورة" });
                          });
                      }}
                    />
                  </Button>

                  {adWebpData && (
                    <Box>
                      <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.75 }}>
                        معاينة WebP المضغوطة ({adSizeKb} KB):
                      </Typography>
                      <Box
                        component="img"
                        src={adWebpData}
                        alt="Preview"
                        sx={{
                          width: "100%",
                          height: 150,
                          borderRadius: "12px",
                          objectFit: "cover",
                          objectPosition: adObjectPos,
                          border: "1px solid #E2E8F0",
                        }}
                      />
                    </Box>
                  )}

                  <Button
                    variant="contained"
                    color="primary"
                    disabled={!adWebpData}
                    onClick={() => {
                      void (async () => {
                        const res = await fetch("/api/admin/ads", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            title: adTitle,
                            imageData: adWebpData,
                            linkUrl: adLinkUrl || null,
                            objectPos: adObjectPos,
                          }),
                        });
                        const data = await res.json();
                        if (data.ok) {
                          setAdTitle("");
                          setAdLinkUrl("");
                          setAdWebpData("");
                          setAdSizeKb(0);
                          setFeedback({ severity: "success", text: "تم نشر الإعلان بنجاح" });
                          await loadOverview();
                        }
                      })();
                    }}
                  >
                    نشر الإعلان
                  </Button>
                </Stack>
              </CardContent>
            </Card>
          </Grid2>

          <Grid2 size={{ xs: 12, md: 7 }}>
            <Card sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 3 }}>
                <Typography variant="h6" fontWeight={700} gutterBottom>
                  الإعلانات المنشورة ({overview.ads?.length ?? 0})
                </Typography>
                <Stack spacing={2}>
                  {(overview.ads ?? []).map((ad) => (
                    <Box
                      key={ad.id}
                      sx={{
                        border: "1px solid #E2E8F0",
                        borderRadius: "12px",
                        p: 1.5,
                        display: "flex",
                        alignItems: "center",
                        gap: 2,
                      }}
                    >
                      <Box
                        component="img"
                        src={ad.imageData}
                        alt={ad.title}
                        sx={{
                          width: 120,
                          height: 68,
                          borderRadius: "8px",
                          objectFit: "cover",
                          objectPosition: ad.objectPos,
                          flexShrink: 0,
                        }}
                      />
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography fontWeight={700} noWrap>
                          {ad.title}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" display="block" noWrap>
                          {ad.linkUrl || "يفتح شاشة إرسال طرد"}
                        </Typography>
                      </Box>
                      <Button
                        size="small"
                        color="error"
                        startIcon={<DeleteIcon />}
                        onClick={() => {
                          showConfirm({
                            title: "تأكيد حذف الإعلان",
                            message: `هل أنت متأكد من حذف الإعلان "${ad.title}"؟`,
                            confirmLabel: "نعم، حذف",
                            destructive: true,
                            onConfirm: async () => {
                              await fetch(`/api/admin/ads/${ad.id}`, { method: "DELETE" });
                              showToast("تم حذف الإعلان", "info");
                              await loadOverview();
                            },
                          });
                        }}
                      >
                        حذف
                      </Button>
                    </Box>
                  ))}
                  {(!overview.ads || overview.ads.length === 0) && (
                    <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 4 }}>
                      لا توجد إعلانات مرفوعة حالياً — يتم عرض شرائح بتكه الافتراضية.
                    </Typography>
                  )}
                </Stack>
              </CardContent>
            </Card>
          </Grid2>
        </Grid2>
      )}

      {overview && tab === "staff" && (
        <Grid2 container spacing={3}>
          <Grid2 size={{ xs: 12, md: 5 }}>
            <Card sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 3 }}>
                <Typography variant="h6" fontWeight={700} gutterBottom>
                  إضافة / تحديث موظف متابعة ورقابة
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  امنح الموظف صلاحياته للدخول إلى لوحة المتابعة والرقابة (`/login/ops`).
                </Typography>
                <Stack spacing={2}>
                  <TextField
                    fullWidth
                    label="البريد الإلكتروني للموظف"
                    placeholder="monitor@example.test"
                    value={staffEmail}
                    onChange={(e) => setStaffEmail(e.target.value)}
                  />
                  <TextField
                    fullWidth
                    type="password"
                    autoComplete="new-password"
                    label="كلمة المرور (8 أحرف على الأقل)"
                    value={staffPassword}
                    onChange={(e) => setStaffPassword(e.target.value)}
                  />
                  <TextField
                    fullWidth
                    label="المسمى الوظيفي"
                    value={staffRoleName}
                    onChange={(e) => setStaffRoleName(e.target.value)}
                  />
                  <Stack direction="row" spacing={1.5}>
                    <TextField
                      fullWidth
                      size="small"
                      type="time"
                      label="بداية الدوام (الشفت)"
                      value={staffShiftStart}
                      onChange={(e) => setStaffShiftStart(e.target.value)}
                      slotProps={{ inputLabel: { shrink: true } }}
                    />
                    <TextField
                      fullWidth
                      size="small"
                      type="time"
                      label="نهاية الدوام (الشفت)"
                      value={staffShiftEnd}
                      onChange={(e) => setStaffShiftEnd(e.target.value)}
                      slotProps={{ inputLabel: { shrink: true } }}
                    />
                  </Stack>
                  <Box>
                    <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
                      الصلاحيات الممنوحة:
                    </Typography>
                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                      {ALL_PERMISSIONS.map((perm) => {
                        const selected = staffPerms.includes(perm.key);
                        return (
                          <Chip
                            key={perm.key}
                            label={perm.label}
                            clickable
                            color={selected ? "primary" : "default"}
                            variant={selected ? "filled" : "outlined"}
                            onClick={() =>
                              setStaffPerms((prev) =>
                                prev.includes(perm.key)
                                  ? prev.filter((p) => p !== perm.key)
                                  : [...prev, perm.key],
                              )
                            }
                          />
                        );
                      })}
                    </Stack>
                  </Box>
                  <Button
                    variant="contained"
                    color="primary"
                    onClick={() => {
                      void (async () => {
                        const res = await fetch("/api/admin/staff", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            email: staffEmail,
                            password: staffPassword,
                            roleName: staffRoleName,
                            permissions: staffPerms,
                            shiftStart: staffShiftStart,
                            shiftEnd: staffShiftEnd,
                          }),
                        });
                        const data = await res.json();
                        if (!data.ok) {
                          setFeedback({ severity: "error", text: data.messageAr ?? "تعذر حفظ الموظف" });
                          return;
                        }
                        setStaffEmail("");
                        setStaffPassword("");
                        setFeedback({ severity: "success", text: "تم حفظ الموظف وصلاحياته بنجاح" });
                        await loadOverview();
                      })();
                    }}
                  >
                    حفظ الصلاحيات
                  </Button>
                </Stack>
              </CardContent>
            </Card>
          </Grid2>

          <Grid2 size={{ xs: 12, md: 7 }}>
            <Card sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 3 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                  <Typography variant="h6" fontWeight={700}>
                    موظفو المتابعة والرقابة ({overview.staffUsers?.length ?? 0})
                  </Typography>
                  <Button size="small" variant="outlined" href="/login/ops">
                    فتح لوحة المتابعة والرقابة
                  </Button>
                </Stack>
                <Stack spacing={2}>
                  {(overview.staffUsers ?? []).map((s) => {
                    const edit = shiftEdits[s.staffId] ?? {
                      start: s.shiftStart ?? "08:00",
                      end: s.shiftEnd ?? "16:00",
                    };
                    return (
                      <Box
                        key={s.staffId}
                        sx={{ border: "1px solid #E2E8F0", borderRadius: 2, p: 2 }}
                      >
                        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                          <Box>
                            <Typography fontWeight={700}>{s.email}</Typography>
                            <Typography variant="caption" color="text.secondary">
                              {s.roleName} · الدوام: {s.shiftStart ?? "08:00"} – {s.shiftEnd ?? "16:00"}
                            </Typography>
                          </Box>
                          <Button
                            size="small"
                            variant="outlined"
                            color={s.isActive ? "warning" : "primary"}
                            onClick={() => {
                              void (async () => {
                                await fetch(`/api/admin/staff/${s.staffId}`, {
                                  method: "PATCH",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ isActive: !s.isActive }),
                                });
                                await loadOverview();
                              })();
                            }}
                          >
                            {s.isActive ? "تعطيل الحساب" : "تفعيل الحساب"}
                          </Button>
                        </Stack>
                        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
                          <TextField
                            size="small"
                            type="time"
                            label="من"
                            value={edit.start}
                            onChange={(e) =>
                              setShiftEdits((prev) => ({
                                ...prev,
                                [s.staffId]: { ...edit, start: e.target.value },
                              }))
                            }
                            slotProps={{ inputLabel: { shrink: true } }}
                            sx={{ width: 130 }}
                          />
                          <TextField
                            size="small"
                            type="time"
                            label="إلى"
                            value={edit.end}
                            onChange={(e) =>
                              setShiftEdits((prev) => ({
                                ...prev,
                                [s.staffId]: { ...edit, end: e.target.value },
                              }))
                            }
                            slotProps={{ inputLabel: { shrink: true } }}
                            sx={{ width: 130 }}
                          />
                          <Button
                            size="small"
                            variant="contained"
                            onClick={() => {
                              void (async () => {
                                const res = await fetch(`/api/admin/staff/${s.staffId}`, {
                                  method: "PATCH",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ shiftStart: edit.start, shiftEnd: edit.end }),
                                });
                                const data = await res.json();
                                if (data.ok) {
                                  setFeedback({ severity: "success", text: `تم تحديث شفت ${s.email}` });
                                  await loadOverview();
                                }
                              })();
                            }}
                          >
                            حفظ الدوام
                          </Button>
                        </Stack>
                        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                          {ALL_PERMISSIONS.map((perm) => {
                            const hasPerm = s.permissions.includes(perm.key);
                            return (
                              <Chip
                                key={perm.key}
                                size="small"
                                label={perm.label}
                                clickable
                                color={hasPerm ? "primary" : "default"}
                                variant={hasPerm ? "filled" : "outlined"}
                                onClick={() => {
                                  const next = hasPerm
                                    ? s.permissions.filter((p) => p !== perm.key)
                                    : [...s.permissions, perm.key];
                                  void (async () => {
                                    await fetch(`/api/admin/staff/${s.staffId}`, {
                                      method: "PATCH",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ permissions: next }),
                                    });
                                    await loadOverview();
                                  })();
                                }}
                              />
                            );
                          })}
                        </Stack>
                      </Box>
                    );
                  })}
                </Stack>
              </CardContent>
            </Card>
          </Grid2>
        </Grid2>
      )}
      {overview && tab === "sorting" && (
        <SortingCenterPanel
          orders={older.orders}
          couriers={overview.couriers}
          sortingHubs={overview.sortingHubs}
          canAssign
          onChanged={() => loadOverview(true)}
        />
      )}

      {tab === "merchants" && <MerchantInbox />}
      {tab === "customers" && <CustomersSection />}
      {tab === "couriers" && <CouriersSection balances={overview?.couriers} />}
      {tab === "discounts" && <DiscountCodesSection />}

      {overview && tab === "complaints" && (
        <Card sx={{ borderRadius: 2 }}>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="h6" fontWeight={700} gutterBottom>
              شكاوى العملاء والدعم الفني ({overview.complaints?.length ?? 0})
            </Typography>
            <Stack spacing={2}>
              {(overview.complaints ?? []).map((c) => (
                <Box key={c.complaintId} sx={{ border: "1px solid #E2E8F0", borderRadius: 2, p: 2 }}>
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
                  <Stack direction="row" spacing={1}>
                    <TextField
                      fullWidth
                      size="small"
                      placeholder="اكتب رد الإدارة على الشكوى..."
                      value={replyByComplaint[c.complaintId] ?? ""}
                      onChange={(e) =>
                        setReplyByComplaint((p) => ({ ...p, [c.complaintId]: e.target.value }))
                      }
                    />
                    <Button
                      variant="contained"
                      onClick={() => {
                        const replyMessage = (replyByComplaint[c.complaintId] ?? "").trim();
                        if (!replyMessage) return;
                        void (async () => {
                          const r = await fetch(`/api/admin/complaints/${encodeURIComponent(c.complaintId)}/reply`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ nextStatus: "IN_PROGRESS", replyMessage }),
                          });
                          const d = await r.json();
                          if (d.ok) {
                            setReplyByComplaint((p) => ({ ...p, [c.complaintId]: "" }));
                            setFeedback({ severity: "success", text: "تم إرسال رد الإدارة على الشكوى" });
                            await loadOverview();
                          }
                        })();
                      }}
                    >
                      إرسال الرد
                    </Button>
                  </Stack>
                </Box>
              ))}
              {(!overview.complaints || overview.complaints.length === 0) && (
                <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 4 }}>
                  لا توجد شكاوى مسجلة حالياً.
                </Typography>
              )}
            </Stack>
          </CardContent>
        </Card>
      )}

      {/* Full Customer Order Details & 7-Stage Workflow Dialog */}
      <Dialog open={Boolean(selectedOrder)} onClose={() => setSelectedOrder(null)} fullWidth maxWidth="sm">
        <DialogTitle fontWeight={800}>
          تفاصيل الطلب ومسار التوصيل — {selectedOrder?.trackingNumber}
        </DialogTitle>
        <DialogContent>
          {selectedOrder && (
            <Stack spacing={2} sx={{ mt: 1 }}>
              {(() => {
                const prog = getAdminDeliveryProgress(selectedOrder);
                return (
                  <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: "#F8FAFC", border: "1px solid #E2E8F0" }}>
                    <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.5 }}>
                      <Typography variant="caption" fontWeight={800} color={`${prog.color}.main`}>
                        {prog.label}
                      </Typography>
                      <Typography variant="caption" fontWeight={700} color="text.secondary">
                        {prog.percent}%
                      </Typography>
                    </Stack>
                    <LinearProgress
                      variant="determinate"
                      value={prog.percent}
                      color={prog.color}
                      sx={{ height: 7, borderRadius: 999 }}
                    />
                  </Box>
                );
              })()}

              <Box sx={{ p: 1.75, borderRadius: 2, bgcolor: "#F8FAFC", border: "1px solid #E2E8F0" }}>
                <Typography variant="subtitle2" fontWeight={800} gutterBottom>
                  البيانات المدخلة من العميل
                </Typography>
                <Typography variant="body2" sx={{ mb: 0.5 }}>
                  <strong>وصف الطرد:</strong> {selectedOrder.parcelBrief || "طرد"} ({selectedOrder.serviceType || "STANDARD"})
                </Typography>
                <Typography variant="body2" sx={{ mb: 0.5 }}>
                  <strong>المرسل / نقطة الاستلام:</strong> {selectedOrder.senderName || "—"} ({selectedOrder.senderPhone || "—"})
                  {" — "}
                  {selectedOrder.senderAddress?.area || "—"}
                  {selectedOrder.senderAddress?.details ? ` · ${selectedOrder.senderAddress.details}` : ""}
                </Typography>
                <Typography variant="body2" sx={{ mb: 0.5 }}>
                  <strong>المستلم / نقطة التسليم:</strong> {selectedOrder.recipient?.name || "—"} ({selectedOrder.recipient?.phone || "—"})
                  {" — "}
                  {selectedOrder.recipient?.address?.area || "—"}
                  {selectedOrder.recipient?.address?.details ? ` · ${selectedOrder.recipient.address.details}` : ""}
                </Typography>
                {selectedOrder.quote && (
                  <Typography variant="body2" color="primary" fontWeight={700}>
                    سعر التوصيل: {selectedOrder.quote.feeAmount} ₪
                  </Typography>
                )}
                {canEditOrderAddress(selectedOrder.status) && (
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => setAddressEditOpen(true)}
                    sx={{ mt: 1.25 }}
                  >
                    تعديل المنطقة / إعادة التسعير
                  </Button>
                )}
              </Box>

              <DeliveryProof orderId={selectedOrder.orderId} status={selectedOrder.status} />
              <CourierDeductionPanel orderId={selectedOrder.orderId} courierName={selectedOrder.assignedCourierName} />

              <PaymentReceiptSection
                payment={selectedOrder.payment}
                trackingNumber={selectedOrder.trackingNumber}
                orderId={selectedOrder.orderId}
                onDecided={(message) => {
                  setSelectedOrder(null);
                  showDialog({ kind: "info", title: "مراجعة الدفع", message });
                  void loadOverview();
                }}
              />

              {selectedOrder.timeline && selectedOrder.timeline.length > 0 && (
                <Box>
                  <Typography variant="subtitle2" fontWeight={800} gutterBottom>
                    السجل الزمني للعملية
                  </Typography>
                  <Stack spacing={0.75}>
                    {selectedOrder.timeline.map((ev, idx) => {
                      const statusMap: Record<string, string> = {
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
                      let noteAr = ev.note ?? "";
                      if (noteAr === "Ops approved parcel order") noteAr = "تمت الموافقة على الطلب من العمليات";
                      else if (noteAr === "Cancelled by customer") noteAr = "تم إلغاء الطلب من قِبل العميل";
                      else if (noteAr.startsWith("Assigned to ") && noteAr.includes("awaiting driver acceptance")) {
                        const drv = noteAr.replace("Assigned to ", "").split(" — ")[0];
                        noteAr = `تم إسناد الطلب إلى ${drv} — بانتظار قبول السائق`;
                      }
                      return (
                        <Box key={idx} sx={{ p: 1.25, borderRadius: 2, bgcolor: "#F8FAFC", border: "1px solid #E2E8F0" }}>
                          <Typography variant="caption" fontWeight={700} display="block">
                            {statusMap[ev.status] ?? ev.status}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {noteAr ? `${noteAr} · ` : ""}
                            {new Date(ev.occurredAt).toLocaleString("ar-EG")}
                          </Typography>
                        </Box>
                      );
                    })}
                  </Stack>
                </Box>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSelectedOrder(null)}>إغلاق</Button>
        </DialogActions>
      </Dialog>
      <OrderAddressEditDialog
        open={addressEditOpen}
        order={selectedOrder}
        zones={overview?.serviceZones ?? []}
        onClose={() => setAddressEditOpen(false)}
        onSaved={(message) => {
          setSelectedOrder(null);
          showToast(message, "success");
          void loadOverview();
        }}
        onError={(message) => showToast(message, "error")}
      />
      <PayoutDialog
        target={payoutTarget}
        onClose={() => setPayoutTarget(null)}
        onDone={(ok, message) => {
          setPayoutTarget(null);
          setFeedback({ severity: ok ? "success" : "error", text: message });
          void loadOverview(true);
        }}
      />
    </DashboardShell>
  );
}
