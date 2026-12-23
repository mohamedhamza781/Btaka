import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Alert,
  Avatar,
  Badge,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Collapse,
  Container,
  Drawer,
  FormControl,
  FormControlLabel,
  IconButton,
  InputAdornment,
  InputLabel,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  MenuItem,
  Paper,
  Select,
  Stack,
  Step,
  StepLabel,
  Stepper,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import {
  Add as AddIcon,
  ArrowForward as ArrowForwardIcon,
  ChevronLeft as ChevronLeftIcon,
  CloudUploadOutlined as UploadIcon,
  ContentCopy as CopyIcon,
  DescriptionOutlined as DocIcon,
  EditOutlined as EditIcon,
  Logout as LogoutIcon,
  MoreHoriz as MoreIcon,
  SettingsOutlined as SettingsIcon,
  WineBarOutlined as FragileIcon,
} from "@mui/icons-material";
import {
  LineBellIcon as BellIcon,
  LineHomeIcon as HomeIcon,
  LineLocationIcon as LocationIcon,
  LineOrdersIcon as OrdersIcon,
  LineParcelIcon as ParcelIcon,
  LineSearchIcon as SearchIcon,
  LineSupportIcon as SupportIcon,
} from "../../components/MinimalLineIcons.tsx";

import type { CustomerSession } from "../auth/CustomerLoginView.tsx";
import { AdBannerCarousel } from "../../components/AdBannerCarousel.tsx";
import { useRealtimeNotifications } from "../../hooks/useRealtimeNotifications.ts";
import { useNotify } from "../../components/NotificationProvider.tsx";
import { readReceiptFileAsDataUrl } from "../../utils/imageReceipt.ts";
import { InstallAppPrompt } from "../../components/InstallAppPrompt.tsx";
import { useOutbox } from "../../hooks/useOutbox.ts";
import { useOnline } from "../../hooks/useOnline.ts";
import { PendingOrders } from "../../components/PendingOrders.tsx";
import { sendOrder } from "../../utils/outbox.ts";
import { clearDraft, loadDraft, saveDraft } from "../../utils/draft.ts";
import { useLiveRefresh } from "../../hooks/useLiveRefresh.ts";
import { ProfileAvatar, ProfilePhotoEditor, useAvatar } from "./ProfileAvatar.tsx";
import { AddressChangeDialog } from "./AddressChangeDialog.tsx";
import { RateOrder } from "./RateOrder.tsx";

type MainTab = "home" | "send" | "orders" | "more";
type AreaTarget = "pickup" | "delivery" | null;

interface AreaOption {
  governorate: "GAZA" | "NORTH_GAZA" | "MIDDLE_AREA" | "KHAN_YUNIS" | "RAFAH";
  label: string;
  /** The zone's own delivery fee, used when no fixed price exists for a pair. */
  fee?: number | null;
}

interface ZonePairPrice {
  fromZone: string;
  toZone: string;
  fixedFee: number;
  expressFee?: number | null;
}

/** The fee shown next to an area while choosing; mirrors the server's zone pricing rule. */
function zonePrice(
  zones: readonly AreaOption[],
  rules: readonly ZonePairPrice[],
  from: string,
  to: string,
  express: boolean,
): number | null {
  const rule = rules.find((r) => (r.fromZone === from && r.toZone === to) || (r.fromZone === to && r.toZone === from));
  if (rule) return express ? (rule.expressFee ?? Math.round(rule.fixedFee * 1.5)) : rule.fixedFee;
  const fees = zones
    .filter((z) => z.label === from || z.label === to)
    .map((z) => z.fee)
    .filter((fee): fee is number => typeof fee === "number" && fee > 0);
  if (fees.length === 0) return null;
  const fee = Math.max(...fees);
  return express ? Math.round(fee * 1.5) : fee;
}

const GAZA_AREAS: AreaOption[] = [
  { governorate: "GAZA", label: "أخر الشيخ رضوان" },
  { governorate: "GAZA", label: "اخر النصر" },
  { governorate: "GAZA", label: "الأزهر" },
  { governorate: "GAZA", label: "الاتصالات والشؤون المالية" },
  { governorate: "GAZA", label: "البلدة القديمة — الساحة" },
  { governorate: "GAZA", label: "التشريعي والجوازات" },
  { governorate: "GAZA", label: "التفاح الغربي" },
  { governorate: "GAZA", label: "الرمال" },
  { governorate: "GAZA", label: "تل الهوا" },
  { governorate: "NORTH_GAZA", label: "شمال غزة — جباليا" },
  { governorate: "MIDDLE_AREA", label: "الوسطى — دير البلح" },
  { governorate: "KHAN_YUNIS", label: "خانيونس — البلد" },
  { governorate: "RAFAH", label: "رفح — وسط البلد" },
];

interface TrackedOrder {
  orderId: string;
  trackingNumber: string;
  parcelBrief?: string;
  status: string;
  courierDisplayName: string | null;
  courierPhone?: string | null;
  courierAvatar?: string | null;
  courierVehicle?: string | null;
  sortingStage?: string | null;
  serviceType?: string;
  feeAmount?: number;
  opsStatus?: "PENDING" | "APPROVED" | "REJECTED";
  opsNote?: string | null;
  courierAccept?: "NONE" | "PENDING" | "ACCEPTED" | "REJECTED";
  failureReason?: string | null;
  etaMinutes?: number | null;
  etaSetAt?: string | null;
  cancelRequest?: "PENDING" | "APPROVED" | "REJECTED" | null;
  sender?: { name?: string; address?: { governorate?: string; area?: string; details?: string } };
  recipient?: { name?: string; address?: { governorate?: string; area?: string; details?: string } };
  createdAt?: string;
  timeline: Array<{ status: string; note?: string; occurredAt: string }>;
}

const DIRECT_STAGE_LABELS = ["قبول الطلب", "في الطريق إليك", "استلمت الطرد", "تم تسليم الطرد"];
const SORTED_STAGE_LABELS = [
  "قبول الطلب",
  "استلمنا الطرد من المُرسِل",
  "وصل إلى مركز الفرز",
  "في الطريق إليك",
  "تم تسليم الطرد",
];

/**
 * Customer-facing progress. An urgent order goes straight to the recipient (four stages); a non-urgent order
 * passes the sorting centre first (five stages). Operations' internal steps never appear here.
 */
function customerStageInfo(o: {
  status: string;
  opsStatus?: string;
  courierAccept?: string;
  sortingStage?: string | null;
  serviceType?: string;
}): { index: number; labels: string[]; chip: string } {
  // Every non-urgent order follows the sorting route, even before Operations route it to the sorting centre.
  const sorted = Boolean(o.sortingStage) || o.serviceType === "STANDARD";
  const labels = sorted ? SORTED_STAGE_LABELS : DIRECT_STAGE_LABELS;
  const pickedUp = o.status === "PARCEL_PICKED_UP" || o.status === "OUT_FOR_DELIVERY";
  let index = 0;
  if (o.status === "DELIVERED") index = labels.length;
  else if (sorted) {
    if (o.sortingStage === "SORTED_FOR_DELIVERY" && (o.courierAccept === "ACCEPTED" || pickedUp)) index = 4;
    else if (o.sortingStage === "IN_SORTING_CENTER" || o.sortingStage === "SORTED_FOR_DELIVERY") index = 3;
    else if ((!o.sortingStage || o.sortingStage === "PICKUP_FOR_SORTING") && pickedUp) index = 2;
    else if (o.opsStatus === "APPROVED") index = 1;
  } else if (pickedUp) index = 3;
  else if (o.courierAccept === "ACCEPTED") index = 2;
  else if (o.opsStatus === "APPROVED") index = 1;
  const chip = index === 0 ? "بانتظار الموافقة" : index === 1 ? "تم قبول الطلب" : labels[index - 1];
  return { index, labels, chip };
}

/** A pill-shaped yes/no switch: the knob slides to the chosen side and the label shows the answer. */
function PillToggle({ checked, onChange, onLabel, offLabel, label }: {
  checked: boolean;
  onChange: (next: boolean) => void;
  onLabel: string;
  offLabel: string;
  label: string;
}) {
  return (
    <Box
      role="switch"
      aria-checked={checked}
      aria-label={label}
      tabIndex={0}
      onClick={() => onChange(!checked)}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          onChange(!checked);
        }
      }}
      sx={{
        position: "relative",
        width: 92,
        height: 38,
        flexShrink: 0,
        borderRadius: 999,
        cursor: "pointer",
        userSelect: "none",
        bgcolor: checked ? "#D97706" : "#E2E8F0",
        transition: "background-color .2s",
        outlineOffset: 2,
        "&:focus-visible": { outline: "2px solid #1241B0" },
      }}
    >
      <Box
        sx={{
          position: "absolute",
          top: 4,
          insetInlineStart: checked ? "calc(100% - 34px)" : 4,
          width: 30,
          height: 30,
          borderRadius: "50%",
          bgcolor: "#FFFFFF",
          boxShadow: "0 1px 4px rgba(15,23,42,.3)",
          transition: "inset-inline-start .2s",
        }}
      />
      <Typography
        sx={{
          position: "absolute",
          top: 0,
          bottom: 0,
          display: "flex",
          alignItems: "center",
          fontWeight: 800,
          fontSize: 13,
          color: checked ? "#FFFFFF" : "#475569",
          insetInlineStart: checked ? 14 : "auto",
          insetInlineEnd: checked ? "auto" : 14,
        }}
      >
        {checked ? onLabel : offLabel}
      </Typography>
    </Box>
  );
}

const ORDER_STATUS_AR: Record<
  string,
  { label: string; color: "primary" | "success" | "warning" | "error" }
> = {
  CREATED: { label: "طلب جديد", color: "warning" },
  AWAITING_COURIER_ASSIGNMENT: { label: "بانتظار تعيين مندوب", color: "warning" },
  COURIER_ASSIGNED: { label: "تم قبول الطلب", color: "primary" },
  PARCEL_PICKED_UP: { label: "استلمت الطرد", color: "primary" },
  PICKED_UP: { label: "استلمت الطرد", color: "primary" },
  OUT_FOR_DELIVERY: { label: "استلمت الطرد", color: "primary" },
  DELIVERED: { label: "تم تسليم الطرد", color: "success" },
  DELIVERY_FAILED: { label: "تعذر التسليم", color: "error" },
  CANCELLED: { label: "ملغي", color: "error" },
};

/** Typed fields kept if the app closes before the order is sent (never the receipt image). */
interface OrderDraft {
  orderDirection: "DELIVER" | "PICKUP";
  storeName: string;
  pickupArea: AreaOption | null;
  pickupDetails: string;
  deliveryArea: AreaOption | null;
  deliveryDetails: string;
  parcelBrief: string;
  isFragile: boolean;
  courierNotes: string;
  senderName: string;
  senderPhone: string;
  recipientName: string;
  recipientPhone: string;
}

interface OrderReply {
  ok: boolean;
  messageAr?: string;
  order: {
    orderId: string;
    trackingNumber: string;
    parcelBrief?: string;
    status: string;
    assignedCourierName?: string | null;
    assignedCourierAvatar?: string | null;
    assignedCourierVehicle?: string | null;
    quote: { feeAmount: number };
    sender: TrackedOrder["sender"];
    recipient: TrackedOrder["recipient"];
    createdAt?: string;
    timeline?: TrackedOrder["timeline"];
  };
}

export function CustomerView({
  customer,
  onCustomerUpdated,
  onLogout,
}: {
  customer?: CustomerSession | null;
  onCustomerUpdated?: (updated: CustomerSession) => void;
  onLogout?: () => void;
} = {}) {
  const draft = useRef(loadDraft<OrderDraft>()).current;
  const requestIdRef = useRef<string | null>(null);
  const { showDialog, showConfirm, showToast } = useNotify();
  const [tab, setTab] = useState<MainTab>("home");
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [orderDirection, setOrderDirection] = useState<"DELIVER" | "PICKUP">(draft.orderDirection ?? "DELIVER");
  const [storeName, setStoreName] = useState(draft.storeName ?? "");
  const [availableZones, setAvailableZones] = useState<AreaOption[]>(GAZA_AREAS);
  const [zoneRules, setZoneRules] = useState<ZonePairPrice[]>([]);
  const [paymentSettings, setPaymentSettings] = useState({
    paymentBeneficiary: "",
    bankName: "",
    bankAccountNumber: "",
    walletName: "",
    walletNumber: "",
    supportPhone: "",
    paymentNoteAr: "يرجى التحويل وإرفاق رقم التتبع في ملاحظات الحوالة عند الدفع",
    paymentQr: "",
    bankTransferEnabled: true,
    eWalletEnabled: true,
  });
  const [intakeStatus, setIntakeStatus] = useState<{
    accepting: boolean;
    pauseMessageAr?: string;
    blackoutEnabled?: boolean;
    blackoutStart?: string;
    blackoutEnd?: string;
  }>({ accepting: true });

  const [pickupArea, setPickupArea] = useState<AreaOption | null>(draft.pickupArea ?? null);
  const [pickupDetails, setPickupDetails] = useState(draft.pickupDetails ?? "");
  const [deliveryArea, setDeliveryArea] = useState<AreaOption | null>(draft.deliveryArea ?? null);
  const [deliveryDetails, setDeliveryDetails] = useState(draft.deliveryDetails ?? "");
  const [parcelBrief, setParcelBrief] = useState(draft.parcelBrief ?? "");
  const [isFragile, setIsFragile] = useState(draft.isFragile ?? false);
  const [courierNotes, setCourierNotes] = useState(draft.courierNotes ?? "");

  const [areaSheetFor, setAreaSheetFor] = useState<AreaTarget>(null);
  const [areaSearch, setAreaSearch] = useState("");
  const [detailsSheetFor, setDetailsSheetFor] = useState<AreaTarget>(null);
  const [tempDetails, setTempDetails] = useState("");

  const [senderName, setSenderName] = useState(draft.senderName ?? (customer?.name || "عميل بتكه"));
  const [senderPhone, setSenderPhone] = useState(draft.senderPhone ?? (customer?.phone || ""));
  const [recipientName, setRecipientName] = useState(draft.recipientName ?? "");
  const [recipientPhone, setRecipientPhone] = useState(draft.recipientPhone ?? "");
  const [isExpress, setIsExpress] = useState(false);
  const serviceType: "STANDARD" | "EXPRESS" = isExpress ? "EXPRESS" : "STANDARD";
  const [paymentMethod, setPaymentMethod] = useState<"BANK_CARD" | "E_WALLET">("BANK_CARD");
  const [receiptFileName, setReceiptFileName] = useState<string>("");
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string>("");

  const [quoteFee, setQuoteFee] = useState<number | null>(null);
  const [quoteDistanceKm, setQuoteDistanceKm] = useState<number | null>(null);
  const [quoteFixedZonePricing, setQuoteFixedZonePricing] = useState<boolean>(false);
  // A discount code the server accepted; the price already includes it (Story 37).
  const [discount, setDiscount] = useState<{ code: string; amount: number; originalFee: number } | null>(null);
  const [discountInput, setDiscountInput] = useState("");
  const [discountError, setDiscountError] = useState("");
  const [discountBusy, setDiscountBusy] = useState(false);

  const [orderFilter, setOrderFilter] = useState("الكل");
  const [trackNumber, setTrackNumber] = useState("");
  const [trackPhone] = useState(customer?.phone || "");
  const [tracked, setTracked] = useState<TrackedOrder | null>(null);
  const [addressOpen, setAddressOpen] = useState(false);
  const [recentOrders, setRecentOrders] = useState<
    Array<{
      orderId: string;
      trackingNumber: string;
      status: string;
      parcelBrief: string;
      assignedCourierName?: string | null;
      assignedCourierAvatar?: string | null;
      assignedCourierVehicle?: string | null;
      sortingStage?: string | null;
      serviceType?: string;
      assignedCourierPhone?: string | null;
      quote?: { feeAmount: number };
      opsStatus?: "PENDING" | "APPROVED" | "REJECTED";
      opsNote?: string | null;
      courierAccept?: "NONE" | "PENDING" | "ACCEPTED" | "REJECTED";
      failureReason?: string | null;
      etaMinutes?: number | null;
      etaSetAt?: string | null;
      cancelRequest?: "PENDING" | "APPROVED" | "REJECTED" | null;
      timeline?: Array<{ status: string; note?: string; occurredAt: string }>;
      rating?: { stars: number } | null;
      sender?: { name?: string; address?: { governorate?: string; area?: string; details?: string } };
      recipient?: { name?: string; phone?: string; address?: { governorate?: string; area?: string; details?: string } };
      createdAt?: string;
    }>
  >([]);

  // Ask once per delivered order; "later" is remembered on this device (Story 28).
  const [askedRatings, setAskedRatings] = useState<string[]>(() => {
    try {
      return JSON.parse(window.localStorage.getItem("batka_asked_ratings") ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const orderToRate = customer
    ? recentOrders.find((o) => o.status === "DELIVERED" && !o.rating && !askedRatings.includes(o.orderId))
    : undefined;
  function stopAsking(orderId: string) {
    const next = [...askedRatings, orderId].slice(-50);
    setAskedRatings(next);
    window.localStorage.setItem("batka_asked_ratings", JSON.stringify(next));
  }

  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [avatarUrl, setAvatarUrl] = useAvatar(Boolean(customer));
  const [editName, setEditName] = useState(customer?.name || "");
  const [editArea, setEditArea] = useState(customer?.address?.area || "");
  const [editDetails, setEditDetails] = useState(customer?.address?.details || "");
  const [editPassword, setEditPassword] = useState("");
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportCategory, setSupportCategory] = useState("مشكلة تقنية أو خلل في التطبيق");
  const [supportMessage, setSupportMessage] = useState("");
  const [parcelComplaintOpen, setParcelComplaintOpen] = useState(false);
  const [parcelComplaintOrder, setParcelComplaintOrder] = useState<{
    orderId: string;
    parcelBrief?: string;
  } | null>(null);
  const [parcelComplaintMessage, setParcelComplaintMessage] = useState("");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [savedAddressesOpen, setSavedAddressesOpen] = useState(false);

  useEffect(() => {
    saveDraft({
      orderDirection, storeName, pickupArea, pickupDetails, deliveryArea, deliveryDetails,
      parcelBrief, isFragile, courierNotes, senderName, senderPhone, recipientName, recipientPhone,
    } satisfies OrderDraft);
  }, [orderDirection, storeName, pickupArea, pickupDetails, deliveryArea, deliveryDetails, parcelBrief, isFragile, courierNotes, senderName, senderPhone, recipientName, recipientPhone]);

  function resetOrderForm() {
    clearDraft();
    setDiscount(null);
    setDiscountInput("");
    setDiscountError("");
    requestIdRef.current = null;
    setPickupArea(null);
    setDeliveryArea(null);
    setQuoteFee(null);
    setQuoteDistanceKm(null);
    setQuoteFixedZonePricing(false);
    setPickupDetails("");
    setDeliveryDetails("");
    setParcelBrief("");
    setCourierNotes("");
    setIsFragile(false);
    setIsExpress(false);
    setStoreName("");
    setRecipientName("");
    setRecipientPhone("");
    setReceiptFileName("");
    setReceiptPreviewUrl("");
    setWizardStep(1);
  }

  const online = useOnline(() => {
    void refreshOrders();
  });
  useLiveRefresh(() => {
    void refreshOrders();
    if (tracked) void handleTrack(tracked.trackingNumber, true);
  });
  const outbox = useOutbox("b2c", (item, data) => {
    const sent = data as unknown as OrderReply;
    showToast(`وصل طلبك للعمليات (رقم التتبع ${sent.order?.trackingNumber ?? ""})`, "success");
    void refreshOrders();
    void item;
  });
  const pendingBlock =
    !online || outbox.items.length > 0 ? (
      <PendingOrders items={outbox.items} online={online} onRetry={() => void outbox.flush()} onDiscard={outbox.discard} />
    ) : null;

  async function refreshOrders() {
    try {
      const params = new URLSearchParams();
      if (customer?.customerId) params.set("customerId", customer.customerId);
      if (customer?.phone) params.set("phone", customer.phone);
      const query = params.toString();
      const res = await fetch(`/api/b2c/orders${query ? `?${query}` : ""}`);
      const data = await res.json();
      if (data.ok && Array.isArray(data.orders)) {
        setRecentOrders(data.orders);
      }
    } catch {
      // Ignore network error on initial load
    }
  }

  useEffect(() => {
    void refreshOrders();
  }, [customer?.customerId, customer?.phone]);

  const {
    permission: pushPermission,
    requestPushPermission,
    notifications,
    unreadCount,
    markAllRead,
  } = useRealtimeNotifications(
    "customer",
    customer?.customerId,
    (ev) => {
      showToast(`${ev.titleAr}: ${ev.bodyAr}`, "info");
      void refreshOrders();
      if (tracked) {
        void handleTrack(tracked.trackingNumber);
      }
    },
  );

  const promptedPushRef = useRef(false);
  useEffect(() => {
    if (promptedPushRef.current) return;
    if (customer && typeof Notification !== "undefined" && pushPermission !== "granted") {
      promptedPushRef.current = true;
      showDialog({
        kind: "info",
        title: "تفعيل الإشعارات الفورية",
        message:
          "الإشعارات غير مفعّلة حالياً. فعّلها لتصلك تنبيهات قبول الطلب ومراحل التوصيل أولاً بأول.",
        primaryActionLabel: "تفعيل الإشعارات الآن",
        onPrimaryAction: () => {
          void requestPushPermission();
        },
        closeLabel: "لاحقاً",
      });
    }
  }, [pushPermission, customer]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/zones");
        const data = await res.json();
        if (data.ok && Array.isArray(data.zones) && data.zones.length > 0) {
          setAvailableZones(
            data.zones.map((z: { name: string; governorate: AreaOption["governorate"]; deliveryFee?: number | null }) => ({
              label: z.name,
              governorate: z.governorate,
              fee: z.deliveryFee ?? null,
            })),
          );
          if (Array.isArray(data.pricingRules)) setZoneRules(data.pricingRules);
        }
      } catch {
        // Fallback to GAZA_AREAS
      }
      try {
        const payRes = await fetch("/api/b2c/payment-settings");
        const payData = await payRes.json();
        if (payData.ok && payData.intake) {
          setIntakeStatus(payData.intake);
        }
        if (payData.ok && payData.paymentSettings) {
          setPaymentSettings(payData.paymentSettings);
          if (!payData.paymentSettings.bankTransferEnabled && payData.paymentSettings.eWalletEnabled) {
            setPaymentMethod("E_WALLET");
          } else if (payData.paymentSettings.bankTransferEnabled && !payData.paymentSettings.eWalletEnabled) {
            setPaymentMethod("BANK_CARD");
          }
        }
      } catch {
        // Fallback to defaults
      }
    })();
  }, []);

  const filteredAreas = availableZones.filter((a) =>
    a.label.includes(areaSearch.trim()),
  );

  function selectAreaAndPromptDetails(area: AreaOption) {
    const target = areaSheetFor;
    if (target === "pickup") setPickupArea(area);
    if (target === "delivery") setDeliveryArea(area);
    setAreaSheetFor(null);
    if (target) {
      setTempDetails(target === "pickup" ? pickupDetails : deliveryDetails);
      setDetailsSheetFor(target);
    }
  }

  const recipientIsMe = Boolean(customer?.phone) && recipientPhone === customer?.phone;

  /** Fills the recipient with the signed-in customer's details, or empties them again. */
  function toggleRecipientIsMe() {
    if (recipientIsMe) {
      setRecipientName("");
      setRecipientPhone("");
      // Only clear the address this button filled in.
      if (deliveryArea?.label === customer?.address?.area && deliveryDetails === (customer?.address?.details ?? "")) {
        setDeliveryArea(null);
        setDeliveryDetails("");
      }
      return;
    }
    setRecipientName(customer?.name ?? "");
    setRecipientPhone(customer?.phone ?? "");
    applySavedAddress();
  }

  function applySavedAddress() {
    const saved = customer?.address;
    if (!saved?.area) return;
    setDeliveryArea({
      label: saved.area,
      governorate: (saved.governorate as AreaOption["governorate"]) || "GAZA",
    });
    setDeliveryDetails(saved.details ?? "");
    setAreaSheetFor(null);
  }

  function saveDetailsSheet() {
    if (detailsSheetFor === "pickup") setPickupDetails(tempDetails);
    if (detailsSheetFor === "delivery") setDeliveryDetails(tempDetails);
    setDetailsSheetFor(null);
  }

  /** Asks for the price; with a code, the server also decides whether the code applies. */
  async function fetchQuote(code: string | null = discount?.code ?? null, keepError = false) {
    if (!pickupArea || !deliveryArea) {
      setQuoteFee(null);
      setQuoteDistanceKm(null);
      setQuoteFixedZonePricing(false);
      return;
    }
    const from = pickupArea;
    const to = deliveryArea;
    try {
    const res = await fetch("/api/b2c/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sender: {
          name: senderName || "عميل بتكه",
          phone: senderPhone || "0599000000",
          address: {
            governorate: from.governorate,
            city: "غزة",
            area: from.label,
            neighborhood: from.label,
            details: pickupDetails || "تفاصيل العنوان",
          },
        },
        recipient: {
          name: recipientName || "مستلم",
          phone: recipientPhone || "0599000000",
          address: {
            governorate: to.governorate,
            city: "غزة",
            area: to.label,
            neighborhood: to.label,
            details: deliveryDetails || "تفاصيل العنوان",
          },
        },
        parcelBrief: parcelBrief || "طرد عادي",
        serviceType,
        scheduleType: "IMMEDIATE",
        ...(code ? { discountCode: code } : {}),
      }),
    });
    const data = await res.json();
    if (data.ok) {
      setQuoteFee(data.quote.feeAmount);
      setQuoteDistanceKm(
        typeof data.quote.distanceKm === "number" && data.quote.distanceKm > 0 ? data.quote.distanceKm : null,
      );
      setQuoteFixedZonePricing(Boolean(data.quote.fixedZonePricing));
      if (!keepError) setDiscountError("");
      setDiscount(
        data.quote.discountCode
          ? { code: data.quote.discountCode, amount: data.quote.discountAmount, originalFee: data.quote.originalFee }
          : null,
      );
    } else if (data.error === "InvalidDiscount") {
      setDiscount(null);
      setDiscountError(data.messageAr ?? "كود الخصم غير صحيح");
      if (discount) void fetchQuote(null, true); // an applied code stopped working: show the normal price
    }
    } catch {
      // Offline: the price is requested again when the order is confirmed.
    }
  }

  useEffect(() => {
    if (!pickupArea || !deliveryArea) {
      setQuoteFee(null);
      setQuoteDistanceKm(null);
      setQuoteFixedZonePricing(false);
      return;
    }
    void fetchQuote();
  }, [pickupArea?.label, deliveryArea?.label, serviceType]);

  async function handleConfirmAndPay() {
    if (!pickupArea || !deliveryArea) {
      showDialog({
        kind: "error",
        title: "بيانات غير مكتملة",
        message: "يرجى اختيار منطقتي الاستلام والتسليم أولاً.",
      });
      return;
    }
    const from = pickupArea;
    const to = deliveryArea;
    const body = {
        customerId: customer?.customerId ?? null,
        isGuest: !customer,
        sender: {
          name: orderDirection === "PICKUP" ? (storeName.trim() || senderName) : senderName,
          phone: senderPhone,
          address: {
            governorate: from.governorate,
            city: "غزة",
            area: from.label,
            neighborhood: from.label,
            details: pickupDetails || "تفاصيل العنوان",
          },
        },
        recipient: {
          name: recipientName,
          phone: recipientPhone,
          address: {
            governorate: to.governorate,
            city: "غزة",
            area: to.label,
            neighborhood: to.label,
            details: deliveryDetails || "تفاصيل العنوان",
          },
        },
        ...(discount ? { discountCode: discount.code } : {}),
        parcelBrief: `[${orderDirection === "PICKUP" ? `من محل: ${storeName.trim() || "متجر"}` : "من شخص لشخص"}] ${parcelBrief || "طرد عادي"}${isFragile ? " (قابل للكسر)" : ""}${courierNotes ? ` — ${courierNotes}` : ""}`,
        serviceType,
        scheduleType: "IMMEDIATE",
        paymentMethod,
        receiptUrl: receiptPreviewUrl || null,
      };
    const requestId = (requestIdRef.current ??= crypto.randomUUID());
    const result = await sendOrder({ url: "/api/b2c/orders", body, requestId });
    if (result.state === "retry") {
      const stored = outbox.enqueue({
        requestId,
        kind: "b2c",
        url: "/api/b2c/orders",
        body,
        summary: `${from.label} ← ${to.label} — ${parcelBrief || "طرد"}`,
        queuedAt: new Date().toISOString(),
      });
      if (!stored) {
        showDialog({
          kind: "error",
          title: "تعذر حفظ الطلب",
          message: "لا يوجد اتصال، ومساحة التخزين على جهازك ممتلئة. حاول عند توفر الاتصال.",
        });
        return;
      }
      resetOrderForm();
      setTab("orders");
      showDialog({
        kind: "warning",
        title: "تم حفظ طلبك على جهازك",
        message: "الاتصال ضعيف أو مقطوع، فحفظنا طلبك هنا وسيُرسل تلقائياً عند عودة الاتصال. الطلب لم يصل للعمليات بعد، فلا تحذف التطبيق قبل ذلك.",
      });
      return;
    }
    const data = (result.state === "sent" ? result.data : { ok: false, messageAr: result.messageAr }) as unknown as OrderReply;
    if (!data.ok) {
      showDialog({
        kind: "error",
        title: "تعذر تأكيد الطلب",
        message: data.messageAr ?? "حدث خطأ أثناء إرسال الطلب، يرجى المحاولة مرة أخرى.",
      });
      return;
    }
    setTracked({
      orderId: data.order.orderId,
      trackingNumber: data.order.trackingNumber,
      parcelBrief: data.order.parcelBrief ?? parcelBrief,
      status: data.order.status,
      courierDisplayName: data.order.assignedCourierName ?? null,
      courierAvatar: data.order.assignedCourierAvatar ?? null,
      courierVehicle: data.order.assignedCourierVehicle ?? null,
      feeAmount: data.order.quote.feeAmount,
      sender: data.order.sender,
      recipient: data.order.recipient,
      createdAt: data.order.createdAt ?? new Date().toISOString(),
      timeline: data.order.timeline ?? [],
    });
    resetOrderForm();
    setTab("orders");
    void refreshOrders();
    showDialog({
      kind: "success",
      title: "تم اعتماد الطلب بنجاح",
      message: "تم تسجيل طلب التوصيل بنجاح وإرساله إلى فريق العمليات والمتابعة للموافقة والتعيين.",
      primaryActionLabel: "عرض تفاصيل الطلب",
      onPrimaryAction: () => {
        setTab("orders");
      },
      closeLabel: "إغلاق",
    });
  }

  async function handleTrack(numOverride?: string, silent = false) {
    const tn = (numOverride ?? trackNumber).trim();
    if (!tn) return;
    let data;
    try {
      const res = await fetch(
        `/api/b2c/track?trackingNumber=${encodeURIComponent(tn)}&phone=${encodeURIComponent(trackPhone)}`,
      );
      data = await res.json();
    } catch {
      if (!silent) {
        showDialog({ kind: "warning", title: "لا يوجد اتصال", message: "تعذر الاتصال بالخادم، تأكد من الإنترنت وأعد المحاولة." });
      }
      return;
    }
    if (!data.ok) {
      if (silent) return;
      setTracked(null);
      showDialog({
        kind: "error",
        title: "تعذر العثور على الطلب",
        message: data.messageAr ?? "يرجى التأكد من رقم التتبع ورقم الهاتف والمحاولة مجدداً.",
      });
      return;
    }
    setTracked(data.order);
  }

  function handleCancelTrackedOrder() {
    if (!tracked) return;
    const targetOrder = tracked;
    showConfirm({
      title: "تأكيد إلغاء الطلب",
      message: "هل أنت متأكد من رغبتك في إلغاء هذا الطلب؟",
      confirmLabel: "نعم، إلغاء الطلب",
      cancelLabel: "تراجع",
      destructive: true,
      onConfirm: async () => {
        let data;
        try {
          const res = await fetch(
            `/api/b2c/orders/${encodeURIComponent(targetOrder.orderId)}/cancel`,
            { method: "POST" },
          );
          data = await res.json();
        } catch {
          showDialog({ kind: "warning", title: "لا يوجد اتصال", message: "لم يتم إرسال طلب الإلغاء. تأكد من الإنترنت وأعد المحاولة." });
          return;
        }
        if (!data.ok) {
          showDialog({
            kind: "error",
            title: "تعذر إلغاء الطلب",
            message: data.messageAr ?? "حدث خطأ أثناء محاولة إلغاء الطلب.",
          });
          return;
        }
        showDialog({
          kind: "success",
          title: data.mode === "QUEUED_FOR_ADMIN" ? "تم رفع طلب الإلغاء" : "تم إلغاء الطلب",
          message:
            data.mode === "QUEUED_FOR_ADMIN"
              ? data.messageAr
              : "تم إلغاء الطلب بنجاح وحفظ التحديث في السجل.",
        });
        await handleTrack(targetOrder.trackingNumber);
        void refreshOrders();
      },
    });
  }

  async function handleSaveProfile() {
    if (!customer?.phone) {
      showDialog({
        kind: "warning",
        title: "تسجيل الدخول مطلوب",
        message: "يرجى تسجيل الدخول بحسابك لتتمكن من تعديل بيانات الملف الشخصي.",
      });
      setEditProfileOpen(false);
      return;
    }
    const res = await fetch("/api/auth/customer/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone: customer.phone,
        name: editName,
        governorate: customer.address?.governorate ?? "GAZA",
        area: editArea,
        details: editDetails,
        ...(editPassword.trim() ? { newPassword: editPassword.trim() } : {}),
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      showDialog({
        kind: "error",
        title: "تعذر حفظ التعديلات",
        message: data.messageAr ?? "حدث خطأ أثناء تحديث الملف الشخصي.",
      });
      return;
    }
    setSenderName(data.customer.name);
    setEditPassword("");
    onCustomerUpdated?.(data.customer);
    setEditProfileOpen(false);
    showDialog({
      kind: "success",
      title: "تم تحديث الملف الشخصي",
      message: "تم حفظ بياناتك الشخصية بنجاح في قاعدة البيانات.",
    });
  }

  async function handleSubmitSupport() {
    if (!supportMessage.trim()) {
      showDialog({
        kind: "warning",
        title: "نص الرسالة مطلوب",
        message: "يرجى كتابة نص الشكوى أو المشكلة قبل الإرسال.",
      });
      return;
    }
    const res = await fetch("/api/complaints", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId: customer?.customerId ?? `guest_${senderPhone || "anon"}`,
        orderId: null,
        message: `[${supportCategory}] ${supportMessage.trim()}`,
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      showDialog({
        kind: "error",
        title: "تعذر إرسال الشكوى",
        message: data.messageAr ?? "حدث خطأ أثناء إرسال الشكوى، يرجى المحاولة لاحقاً.",
      });
      return;
    }
    setSupportMessage("");
    setSupportOpen(false);
    showDialog({
      kind: "success",
      title: "تم إرسال الشكوى بنجاح",
      message: "تم استلام رسالتك وإرسالها مباشرة إلى فريق الإدارة والمتابعة.",
    });
  }

  async function handleSubmitParcelComplaint() {
    if (!parcelComplaintOrder) return;
    if (!parcelComplaintMessage.trim()) {
      showDialog({
        kind: "warning",
        title: "نص الملاحظة مطلوب",
        message: "يرجى كتابة الشكوى أو الملاحظة حول الطرد قبل الإرسال.",
      });
      return;
    }
    const res = await fetch("/api/complaints", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId: customer?.customerId ?? `guest_${senderPhone || "anon"}`,
        orderId: parcelComplaintOrder.orderId,
        message: `[شكوى / ملاحظة على طرد] ${parcelComplaintMessage.trim()}`,
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      showDialog({
        kind: "error",
        title: "تعذر إرسال الملاحظة",
        message: data.messageAr ?? "حدث خطأ أثناء إرسال الملاحظة، يرجى المحاولة لاحقاً.",
      });
      return;
    }
    setParcelComplaintMessage("");
    setParcelComplaintOpen(false);
    setParcelComplaintOrder(null);
    showDialog({
      kind: "success",
      title: "تم إرسال الملاحظة بنجاح",
      message: "تم إرسال شكواك وملاحظتك على الطرد مباشرة إلى الإدارة وفريق العمليات.",
    });
  }

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "#F8FAFC", pb: 13 }}>
      <Container maxWidth="xs" sx={{ pt: 2, px: 2.25 }}>

        {/* SCREEN 1: HOME (Image 1 Exact Layout, Batka Colors) */}
        {tab === "home" && (
          <Stack spacing={2.25}>
            {/* Top Row: Welcome on right, Bell on left */}
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Box>
                <Typography variant="caption" color="text.secondary" display="block">
                  مرحباً بك في بتكه
                </Typography>
                <Typography variant="subtitle1" fontWeight={800}>
                  {customer?.name || "توصيل الطرود السريع"}
                </Typography>
              </Box>

              <IconButton
                sx={{ bgcolor: "#EEF3FB", width: 42, height: 42 }}
                onClick={() => {
                  setNotificationsOpen(true);
                  markAllRead();
                }}
                title="الإشعارات"
              >
                <Badge badgeContent={unreadCount} color="error">
                  <BellIcon color="primary" fontSize="small" />
                </Badge>
              </IconButton>
            </Stack>

            {/* Search Pill */}
            <TextField
              fullWidth
              placeholder="ابحث عن طلب أو رقم تتبع..."
              value={trackNumber}
              onChange={(e) => setTrackNumber(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  setTab("orders");
                  void handleTrack();
                }
              }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon color="action" />
                  </InputAdornment>
                ),
                sx: {
                  borderRadius: 999,
                  bgcolor: "#FFFFFF",
                  "& fieldset": { borderColor: "#E2E8F0" },
                },
              }}
            />

            {/* Quick Action Outlined Icon Cards with Label Below */}
            <Stack direction="row" spacing={1.5} justifyContent="space-between">
              {[
                { label: "طرود", icon: <ParcelIcon color="primary" />, onClick: () => setTab("send") },
                { label: "طلباتي", icon: <OrdersIcon color="primary" />, onClick: () => setTab("orders") },
                { label: "الدعم", icon: <SupportIcon color="primary" />, onClick: () => setSupportOpen(true) },
              ].map((item) => (
                <Box
                  key={item.label}
                  onClick={item.onClick}
                  sx={{ textAlign: "center", cursor: "pointer", flex: 1 }}
                >
                  <Card
                    variant="outlined"
                    sx={{
                      width: 60,
                      height: 60,
                      mx: "auto",
                      mb: 0.75,
                      borderRadius: "16px",
                      bgcolor: "#FFFFFF",
                      border: "1px solid #E2E8F0",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      transition: "border-color 0.2s",
                      "&:hover": { borderColor: "primary.main" },
                      "& svg": { fontSize: 26 },
                    }}
                  >
                    {item.icon}
                  </Card>
                  <Typography variant="caption" fontWeight={700} color="text.primary">
                    {item.label}
                  </Typography>
                </Box>
              ))}
            </Stack>

            {/* Single-Slide Swipeable Ad Banner Carousel */}
            <AdBannerCarousel onDefaultClick={() => setTab("send")} />
            <InstallAppPrompt />

            {pendingBlock}

            {/* Recent Orders Header */}
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="subtitle1" fontWeight={800}>
                الطلبات الأخيرة
              </Typography>
              <Button size="small" onClick={() => setTab("orders")} sx={{ fontWeight: 700 }}>
                عرض الكل
              </Button>
            </Stack>

            {/* Recent Order Rows (live from /api/b2c/orders) */}
            {recentOrders.map((ord) => {
              const base = ORDER_STATUS_AR[ord.status] ?? { label: ord.status, color: "primary" as const };
              // Active orders show the customer-facing stage; terminal states keep their own wording.
              const stageNow = customerStageInfo(ord);
              const st =
                ["CREATED", "AWAITING_COURIER_ASSIGNMENT", "COURIER_ASSIGNED", "PARCEL_PICKED_UP", "PICKED_UP", "OUT_FOR_DELIVERY"].includes(ord.status) &&
                ord.opsStatus !== "REJECTED"
                  ? { label: stageNow.chip, color: stageNow.index === 0 ? ("warning" as const) : ("primary" as const) }
                  : base;
              return (
              <Card
                key={ord.orderId}
                onClick={() => {
                  setTracked({
                    orderId: ord.orderId,
                    trackingNumber: ord.trackingNumber,
                    parcelBrief: ord.parcelBrief,
                    status: ord.status,
                    courierDisplayName: ord.assignedCourierName ?? null,
                    courierPhone: ord.assignedCourierPhone ?? null,
                    courierAvatar: ord.assignedCourierAvatar ?? null,
                    courierVehicle: ord.assignedCourierVehicle ?? null,
                    sortingStage: ord.sortingStage ?? null,
                    serviceType: ord.serviceType,
                    feeAmount: ord.quote?.feeAmount,
                    opsStatus: ord.opsStatus ?? "PENDING",
                    opsNote: ord.opsNote ?? null,
                    courierAccept: ord.courierAccept ?? "NONE",
                    failureReason: ord.failureReason ?? null,
                    cancelRequest: ord.cancelRequest ?? null,
                    etaMinutes: ord.etaMinutes ?? null,
                    etaSetAt: ord.etaSetAt ?? null,
                    sender: ord.sender,
                    recipient: ord.recipient,
                    createdAt: ord.createdAt,
                    timeline: ord.timeline ?? [],
                  });
                  setTab("orders");
                  void handleTrack(ord.trackingNumber);
                }}
                sx={{ borderRadius: 3.5, cursor: "pointer", borderColor: "#EEF2F7" }}
              >
                <CardContent sx={{ py: 1.75 }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                    <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0, flex: 1 }}>
                      <Box
                        sx={{
                          width: 44,
                          height: 44,
                          flexShrink: 0,
                          borderRadius: 3,
                          bgcolor: "#EEF3FB",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <ParcelIcon color="primary" />
                      </Box>
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography variant="subtitle2" fontWeight={700} noWrap>
                          {ord.parcelBrief}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" display="block" noWrap>
                          من {ord.sender?.address?.area || "—"} إلى {ord.recipient?.address?.area || "—"}
                        </Typography>
                      </Box>
                    </Stack>
                    <Chip
                      label={st.label}
                      color={st.color}
                      size="small"
                      sx={{ fontWeight: 700, flexShrink: 0 }}
                    />
                  </Stack>
                </CardContent>
              </Card>
              );
            })}
          </Stack>
        )}

        {/* SCREEN 2: 3-STEP WIZARD (Images 4, 5, 6 Exact Layout) */}
        {tab === "send" && (
          <Stack spacing={2}>
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <IconButton
                onClick={() =>
                  wizardStep > 1 ? setWizardStep((s) => (s - 1) as 1 | 2) : setTab("home")
                }
              >
                <ArrowForwardIcon />
              </IconButton>
              <Typography variant="h6" fontWeight={800}>
                إرسال طرد
              </Typography>
              <Box sx={{ width: 40 }} />
            </Stack>

            {/* 1 — 2 — 3 Circles with equal spacing */}
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 1.5,
                pb: 0.5,
                px: 3,
              }}
            >
              {[1, 2, 3].map((stepNum) => (
                <Box key={stepNum} sx={{ display: "contents" }}>
                  <Box
                    sx={{
                      width: 34,
                      height: 34,
                      flexShrink: 0,
                      borderRadius: "50%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontWeight: 800,
                      fontSize: "0.9rem",
                      bgcolor: wizardStep === stepNum ? "primary.main" : "#E2E8F0",
                      color: wizardStep === stepNum ? "#FFFFFF" : "#64748B",
                    }}
                  >
                    {stepNum}
                  </Box>
                  {stepNum < 3 && (
                    <Box sx={{ flex: 1, height: 2, bgcolor: "#CBD5E1", borderRadius: 1 }} />
                  )}
                </Box>
              ))}
            </Box>

            {wizardStep === 1 && (
              <Stack spacing={2.25}>
                {/* Intro Header */}
                <Stack direction="row" spacing={1.5} alignItems="center">
                  <Box
                    sx={{
                      width: 44,
                      height: 44,
                      borderRadius: 3,
                      bgcolor: "#EEF3FB",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <ParcelIcon color="primary" />
                  </Box>
                  <Box>
                    <Typography variant="subtitle1" fontWeight={800}>
                      {orderDirection === "PICKUP"
                        ? "استلام غرض من محل / متجر"
                        : "توصيل طرد من شخص لشخص"}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {orderDirection === "PICKUP"
                        ? "نشتري أو نستلم الغرض من المحل ونوصله إلى موقعك"
                        : "نستلم الطرد من الشخص المرسل ونوصله للمستلم"}
                    </Typography>
                  </Box>
                </Stack>

                {/* Deliver (Person-to-Person) vs Pickup (From Store) Toggle */}
                <Stack direction="row" spacing={1}>
                  <Button
                    fullWidth
                    variant={orderDirection === "DELIVER" ? "contained" : "outlined"}
                    onClick={() => setOrderDirection("DELIVER")}
                    sx={{ borderRadius: "10px", fontWeight: 700, py: 1 }}
                  >
                    من شخص لشخص
                  </Button>
                  <Button
                    fullWidth
                    variant={orderDirection === "PICKUP" ? "contained" : "outlined"}
                    onClick={() => setOrderDirection("PICKUP")}
                    sx={{ borderRadius: "10px", fontWeight: 700, py: 1 }}
                  >
                    من محل / متجر
                  </Button>
                </Stack>

                {!intakeStatus.accepting && (
                  <Alert severity="warning" sx={{ borderRadius: 2.5 }}>
                    {intakeStatus.pauseMessageAr || "تم إيقاف استقبال الطلبات الجديدة مؤقتاً."}
                  </Alert>
                )}

                {orderDirection === "PICKUP" && (
                  <TextField
                    fullWidth
                    size="small"
                    label="اسم المحل / المتجر"
                    placeholder="مثال: صيدلية الشفاء / سوبرماركت النور / محل..."
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    sx={{ "& .MuiOutlinedInput-root": { borderRadius: 3, bgcolor: "#FFFFFF" } }}
                  />
                )}

                {/* Pickup Row (Original Sleek Design + Bottom Sheet) */}
                <ListItemButton
                  onClick={() => setAreaSheetFor("pickup")}
                  sx={{ borderRadius: 3, bgcolor: "#FFFFFF", border: "1px solid #EEF2F7", py: 1.5 }}
                >
                  <ListItemIcon sx={{ minWidth: 48 }}>
                    <Box sx={{ width: 38, height: 38, borderRadius: "50%", bgcolor: "#EEF3FB", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <LocationIcon color="primary" fontSize="small" />
                    </Box>
                  </ListItemIcon>
                  <ListItemText
                    primary={
                      <Typography variant="caption" color="text.secondary">
                        {orderDirection === "PICKUP" ? "من أي محل / منطقة نُحضر الطلب؟" : "من أين نستلم الطرد؟"}
                      </Typography>
                    }
                    secondary={
                      <Typography variant="subtitle2" fontWeight={700} color="text.primary">
                        {pickupArea ? `${pickupArea.label}${pickupDetails ? ` — ${pickupDetails}` : ""}` : "اختر المنطقة وأدخل العنوان"}
                      </Typography>
                    }
                  />
                  <ChevronLeftIcon color="action" />
                </ListItemButton>

                {/* Delivery Row (Original Sleek Design + Bottom Sheet) */}
                <ListItemButton
                  onClick={() => setAreaSheetFor("delivery")}
                  sx={{ borderRadius: 3, bgcolor: "#FFFFFF", border: "1px solid #EEF2F7", py: 1.5 }}
                >
                  <ListItemIcon sx={{ minWidth: 48 }}>
                    <Box sx={{ width: 38, height: 38, borderRadius: "50%", bgcolor: "#EEF3FB", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <LocationIcon color="primary" fontSize="small" />
                    </Box>
                  </ListItemIcon>
                  <ListItemText
                    primary={
                      <Typography variant="caption" color="text.secondary">
                        {orderDirection === "PICKUP" ? "مكان التسليم إليك (موقعك)" : "إلى أين تريد توصيله؟"}
                      </Typography>
                    }
                    secondary={
                      <Typography variant="subtitle2" fontWeight={700} color="text.primary">
                        {deliveryArea ? `${deliveryArea.label}${deliveryDetails ? ` — ${deliveryDetails}` : ""}` : "اختر المنطقة وأدخل العنوان"}
                      </Typography>
                    }
                  />
                  <ChevronLeftIcon color="action" />
                </ListItemButton>

                {/* What's inside parcel */}
                <Box>
                  <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 1 }}>
                    <Box sx={{ width: 34, height: 34, borderRadius: 2.5, bgcolor: "#EEF3FB", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <DocIcon color="primary" fontSize="small" />
                    </Box>
                    <Typography variant="subtitle2" fontWeight={800}>
                      {orderDirection === "PICKUP"
                        ? "ما الغرض المطلوب إحضاره من المحل؟"
                        : "ماذا يوجد داخل الطرد؟"}
                    </Typography>
                  </Stack>
                  <TextField
                    fullWidth
                    multiline
                    rows={2}
                    placeholder={
                      orderDirection === "PICKUP"
                        ? "اكتب اسم الغرض أو الطلبية المطلوب شراؤها/استلامها من المحل..."
                        : "اكتب ما يحمله طردك..."
                    }
                    value={parcelBrief}
                    onChange={(e) => setParcelBrief(e.target.value.slice(0, 500))}
                    helperText={`${parcelBrief.length}/500`}
                    sx={{ "& .MuiOutlinedInput-root": { borderRadius: 3.5, bgcolor: "#FFFFFF" } }}
                  />
                </Box>

                {/* Express Delivery Option */}
                <Box
                  sx={{
                    p: 1.5,
                    borderRadius: 3,
                    border: isExpress ? "1.5px solid #1241B0" : "1px solid #E2E8F0",
                    bgcolor: isExpress ? "#EBF1FC" : "#FFFFFF",
                  }}
                >
                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={isExpress}
                        onChange={(e) => setIsExpress(e.target.checked)}
                        color="primary"
                      />
                    }
                    label={
                      <Box>
                        <Typography variant="subtitle2" fontWeight={800}>
                          طلب توصيل سريع فوري
                        </Typography>
                        <Typography variant="caption" color="text.secondary" display="block">
                          يتم احتساب سعر التوصيل السريع حسب المناطق المحددة
                        </Typography>
                      </Box>
                    }
                    sx={{ m: 0, width: "100%", alignItems: "flex-start" }}
                  />
                </Box>

                {/* Fragile Toggle */}
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Stack direction="row" spacing={1.25} alignItems="center">
                    <Box sx={{ width: 34, height: 34, borderRadius: 2.5, bgcolor: "#FFF8DB", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <FragileIcon sx={{ color: "#D97706" }} fontSize="small" />
                    </Box>
                    <Box>
                      <Typography variant="subtitle2" fontWeight={800}>
                        هل الطرد قابل للكسر؟
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        أضف ملاحظاتك الإضافية...
                      </Typography>
                    </Box>
                  </Stack>
                  <PillToggle checked={isFragile} onChange={setIsFragile} onLabel="نعم" offLabel="لا" label="هل الطرد قابل للكسر؟" />
                </Stack>

                {/* Optional Notes */}
                <Box>
                  <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 1 }}>
                    <Box sx={{ width: 34, height: 34, borderRadius: 2.5, bgcolor: "#EEF3FB", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <DocIcon color="primary" fontSize="small" />
                    </Box>
                    <Typography variant="subtitle2" fontWeight={800}>
                      ملاحظات للمندوب (اختياري)
                    </Typography>
                  </Stack>
                  <TextField
                    fullWidth
                    placeholder="اكتب أي ملاحظات إضافية..."
                    value={courierNotes}
                    onChange={(e) => setCourierNotes(e.target.value)}
                    sx={{ "& .MuiOutlinedInput-root": { borderRadius: 3.5, bgcolor: "#FFFFFF" } }}
                  />
                </Box>

                <Button
                  fullWidth
                  size="large"
                  variant="contained"
                  color="primary"
                  onClick={() => {
                    if (!pickupArea?.label?.trim() || !deliveryArea?.label?.trim()) {
                      showDialog({
                        kind: "warning",
                        title: "اختيار المناطق مطلوب",
                        message: "يرجى اختيار منطقة الاستلام ومنطقة التسليم من القائمة المعتمدة.",
                      });
                      return;
                    }
                    if (!pickupDetails.trim() || !deliveryDetails.trim()) {
                      showDialog({
                        kind: "warning",
                        title: "العنوان التفصيلي مطلوب",
                        message: "يرجى كتابة العنوان التفصيلي لكل من نقطة الاستلام ونقطة التسليم.",
                      });
                      return;
                    }
                    if (orderDirection === "PICKUP" && !storeName.trim()) {
                      showDialog({
                        kind: "warning",
                        title: "اسم المحل مطلوب",
                        message: "يرجى كتابة اسم المحل أو المتجر المطلوب إحضار الغرض منه.",
                      });
                      return;
                    }
                    setWizardStep(2);
                  }}
                  sx={{ py: 1.4, borderRadius: 999, fontWeight: 800 }}
                >
                  التالي
                </Button>
              </Stack>
            )}

            {wizardStep === 2 && (
              <Card sx={{ borderRadius: "12px" }}>
                <CardContent sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" fontWeight={800} gutterBottom>
                    {orderDirection === "PICKUP" ? "بيانات المحل والمستلم" : "بيانات المرسل والمستلم"}
                  </Typography>
                  <Stack spacing={1.75}>
                    {orderDirection === "PICKUP" ? (
                      <>
                        <TextField fullWidth label="اسم المحل / المتجر" value={storeName} onChange={(e) => setStoreName(e.target.value)} />
                        <TextField fullWidth label="هاتف المحل (اختياري)" value={senderPhone} onChange={(e) => setSenderPhone(e.target.value)} />
                        {customer && (
                          <Button
                            size="small"
                            variant={recipientIsMe ? "contained" : "outlined"}
                            onClick={toggleRecipientIsMe}
                            sx={{ alignSelf: "flex-start", borderRadius: 999, fontWeight: 700 }}
                          >
                            {recipientIsMe ? "أنا المستلم ✓" : "أنا المستلم (عبّي بياناتي)"}
                          </Button>
                        )}
                        <TextField fullWidth label="اسم المستلم" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} />
                        <TextField fullWidth label="رقم جوال المستلم" value={recipientPhone} onChange={(e) => setRecipientPhone(e.target.value)} />
                      </>
                    ) : (
                      <>
                        <TextField fullWidth label="اسم المرسل" value={senderName} onChange={(e) => setSenderName(e.target.value)} />
                        <TextField fullWidth label="هاتف المرسل" value={senderPhone} onChange={(e) => setSenderPhone(e.target.value)} />
                        {customer && (
                          <Button
                            size="small"
                            variant={recipientIsMe ? "contained" : "outlined"}
                            onClick={toggleRecipientIsMe}
                            sx={{ alignSelf: "flex-start", borderRadius: 999, fontWeight: 700 }}
                          >
                            {recipientIsMe ? "أنا المستلم ✓" : "أنا المستلم (عبّي بياناتي)"}
                          </Button>
                        )}
                        <TextField fullWidth label="اسم المستلم" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} />
                        <TextField fullWidth label="هاتف المستلم" value={recipientPhone} onChange={(e) => setRecipientPhone(e.target.value)} />
                      </>
                    )}
                    <Button
                      fullWidth
                      size="large"
                      variant="contained"
                      color="primary"
                      onClick={() => {
                        void fetchQuote();
                        setWizardStep(3);
                      }}
                      sx={{ py: 1.35, borderRadius: 999, fontWeight: 800 }}
                    >
                      التالي
                    </Button>
                  </Stack>
                </CardContent>
              </Card>
            )}

            {wizardStep === 3 && (
              <Card sx={{ borderRadius: "12px" }}>
                <CardContent sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" fontWeight={800} gutterBottom>
                    ملخص الرسوم والدفع الإلكتروني
                  </Typography>

                  <Box sx={{ p: 2, borderRadius: 3, bgcolor: "#EBF1FC", mb: 2 }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center">
                      <Typography fontWeight={700}>رسوم التوصيل:</Typography>
                      <Typography fontWeight={800} color="primary">
                        {quoteFee !== null ? `${quoteFee} ₪` : "—"}
                      </Typography>
                    </Stack>
                    {quoteDistanceKm !== null && (
                      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 0.75 }}>
                        <Typography variant="body2" color="text.secondary" fontWeight={600}>
                          المسافة التقريبية:
                        </Typography>
                        <Typography variant="body2" color="text.secondary" fontWeight={700}>
                          {quoteDistanceKm} كم تقريباً
                        </Typography>
                      </Stack>
                    )}
                    {quoteFee !== null && !quoteFixedZonePricing && (
                      <Typography variant="caption" color="text.secondary" sx={{ mt: 0.75, display: "block" }}>
                        لم تُسجّل تسعيرة مخصصة لهذا المسار بعد — تم تطبيق التعرفة الأساسية.
                      </Typography>
                    )}
                    {discount && (
                      <Stack direction="row" justifyContent="space-between" sx={{ mt: 0.75 }}>
                        <Typography variant="body2" color="success.main" fontWeight={700}>
                          خصم ({discount.code}): -{discount.amount} ₪
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ textDecoration: "line-through" }}>
                          {discount.originalFee} ₪
                        </Typography>
                      </Stack>
                    )}
                    <FormControlLabel
                      control={
                        <Checkbox
                          size="small"
                          checked={isExpress}
                          onChange={(e) => setIsExpress(e.target.checked)}
                          color="primary"
                        />
                      }
                      label={
                        <Typography variant="body2" fontWeight={700}>
                          طلب توصيل سريع فوري {isExpress ? "(مفعّل)" : ""}
                        </Typography>
                      }
                      sx={{ mt: 0.75, mx: 0 }}
                    />
                  </Box>

                  <Box sx={{ mb: 2 }}>
                    {discount ? (
                      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ p: 1.5, borderRadius: 2, bgcolor: "#ECFDF5", border: "1px solid #A7F3D0" }}>
                        <Typography variant="body2" fontWeight={700} color="success.main">
                          تم تطبيق كود الخصم {discount.code}
                        </Typography>
                        <Button
                          size="small"
                          color="inherit"
                          onClick={() => {
                            setDiscountInput("");
                            void fetchQuote(null);
                          }}
                        >
                          إزالة
                        </Button>
                      </Stack>
                    ) : (
                      <Stack direction="row" spacing={1} alignItems="flex-start">
                        <TextField
                          size="small"
                          fullWidth
                          label="كود الخصم (إن وجد)"
                          value={discountInput}
                          error={Boolean(discountError)}
                          helperText={discountError}
                          onChange={(e) => {
                            setDiscountInput(e.target.value.toUpperCase());
                            if (discountError) setDiscountError("");
                          }}
                          slotProps={{ htmlInput: { maxLength: 40, autoCapitalize: "characters", dir: "ltr" } }}
                        />
                        <Button
                          variant="outlined"
                          disabled={discountBusy || discountInput.trim().length < 3}
                          sx={{ minHeight: 40, whiteSpace: "nowrap", px: 2.5 }}
                          onClick={() => {
                            setDiscountBusy(true);
                            void fetchQuote(discountInput.trim()).finally(() => setDiscountBusy(false));
                          }}
                        >
                          تطبيق
                        </Button>
                      </Stack>
                    )}
                  </Box>

                  <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
                    {paymentSettings.bankTransferEnabled && paymentSettings.bankAccountNumber && (
                      <Button fullWidth variant={paymentMethod === "BANK_CARD" ? "contained" : "outlined"} onClick={() => setPaymentMethod("BANK_CARD")}>
                        تحويل بنكي
                      </Button>
                    )}
                    {paymentSettings.eWalletEnabled && paymentSettings.walletNumber && (
                      <Button fullWidth variant={paymentMethod === "E_WALLET" ? "contained" : "outlined"} onClick={() => setPaymentMethod("E_WALLET")}>
                        محفظة إلكترونية
                      </Button>
                    )}
                  </Stack>

                  {!paymentSettings.bankAccountNumber && !paymentSettings.walletNumber && (
                    <Alert severity="warning" sx={{ mb: 2 }}>
                      بيانات الدفع غير متوفرة حالياً، يرجى التواصل مع الدعم.
                    </Alert>
                  )}

                  {/* Transfer Details Box */}
                  <Box sx={{ p: 2, borderRadius: 3, border: "1px solid #E2E8F0", bgcolor: "#F8FAFC", mb: 2 }}>
                    <Typography variant="subtitle2" fontWeight={800} gutterBottom>
                      بيانات التحويل المالي
                    </Typography>
                    <Stack spacing={0.75}>
                      <Typography variant="body2">
                        <strong>الجهة المستفيدة:</strong> {paymentSettings.paymentBeneficiary}
                      </Typography>
                      <Typography variant="body2">
                        <strong>البنك / المحفظة:</strong>{" "}
                        {paymentMethod === "BANK_CARD" ? paymentSettings.bankName : paymentSettings.walletName}
                      </Typography>
                      <Stack direction="row" justifyContent="space-between" alignItems="center">
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                          {paymentMethod === "BANK_CARD"
                            ? paymentSettings.bankAccountNumber
                            : paymentSettings.walletNumber}
                        </Typography>
                        <Button
                          size="small"
                          startIcon={<CopyIcon fontSize="small" />}
                          onClick={() => {
                            const val =
                              paymentMethod === "BANK_CARD"
                                ? paymentSettings.bankAccountNumber
                                : paymentSettings.walletNumber;
                            void navigator.clipboard?.writeText(val);
                            showToast("تم نسخ رقم الحساب/المحفظة", "success");
                          }}
                        >
                          نسخ
                        </Button>
                      </Stack>
                      {paymentSettings.paymentNoteAr && (
                        <Typography variant="caption" color="text.secondary" sx={{ pt: 0.5 }}>
                          {paymentSettings.paymentNoteAr}
                        </Typography>
                      )}
                    </Stack>
                  </Box>

                  {paymentSettings.paymentQr && (
                    <Box sx={{ p: 2, borderRadius: 3, border: "1px solid #E2E8F0", bgcolor: "#FFFFFF", textAlign: "center", mb: 2 }}>
                      <Typography variant="subtitle2" fontWeight={800} gutterBottom>
                        امسح رمز QR للدفع
                      </Typography>
                      <Box component="img" src={paymentSettings.paymentQr} alt="رمز QR للدفع" sx={{ width: 180, maxWidth: "100%", objectFit: "contain" }} />
                      <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.75 }}>
                        المبلغ المطلوب: {quoteFee !== null ? `${quoteFee} ₪` : "—"}
                      </Typography>
                    </Box>
                  )}

                  {/* Upload Transfer Receipt Image */}
                  <Box
                    component="label"
                    sx={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 0.75,
                      p: 2,
                      mb: 2.5,
                      borderRadius: 3,
                      border: "1.5px dashed #1241B0",
                      bgcolor: "#F8FAFC",
                      cursor: "pointer",
                      textAlign: "center",
                    }}
                  >
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setReceiptFileName(file.name);
                          try {
                            const dataUrl = await readReceiptFileAsDataUrl(file);
                            setReceiptPreviewUrl(dataUrl);
                          } catch {
                            showDialog({
                              kind: "error",
                              title: "ملف غير صالح",
                              message: "يرجى اختيار صورة صالحة (PNG / JPG / WebP) لإشعار التحويل.",
                            });
                          }
                        }
                      }}
                    />
                    <UploadIcon color="primary" />
                    <Typography variant="subtitle2" fontWeight={700} color="primary">
                      {receiptFileName ? `تم إرفاق الإشعار: ${receiptFileName}` : "ارفع صورة إشعار التحويل"}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      صورة واضحة لإيصال التحويل البنكي أو المحفظة (PNG / JPG)
                    </Typography>
                    {receiptPreviewUrl && (
                      <Box
                        component="img"
                        src={receiptPreviewUrl}
                        alt="إشعار التحويل"
                        sx={{ mt: 1, maxHeight: 110, borderRadius: 2, border: "1px solid #E2E8F0" }}
                      />
                    )}
                  </Box>

                  {!intakeStatus.accepting && (
                    <Alert severity="warning" sx={{ mb: 2, borderRadius: 2 }}>
                      {intakeStatus.pauseMessageAr || "تم إيقاف استقبال الطلبات الجديدة مؤقتاً."}
                    </Alert>
                  )}

                  <Button
                    fullWidth
                    size="large"
                    variant="contained"
                    color="primary"
                    disabled={!intakeStatus.accepting || quoteFee === null || !pickupArea || !deliveryArea}
                    onClick={() => void handleConfirmAndPay()}
                    sx={{ py: 1.4, borderRadius: 999, fontWeight: 800 }}
                  >
                    {quoteFee !== null
                      ? `تأكيد الطلب وإرسال الإشعار (${quoteFee} ₪)`
                      : "اختر منطقتي الاستلام والتسليم أولاً"}
                  </Button>
                </CardContent>
              </Card>
            )}
          </Stack>
        )}

        {/* SCREEN 3: ORDERS (Image 2 Exact Layout) */}
        {tab === "orders" && (
          <Stack spacing={2}>
            <Typography variant="h6" fontWeight={800} align="center">
              طلباتي
            </Typography>
            {pendingBlock}

            <TextField
              fullWidth
              placeholder="ابحث عن طلب"
              value={trackNumber}
              onChange={(e) => setTrackNumber(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleTrack();
              }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon color="action" />
                  </InputAdornment>
                ),
                sx: { borderRadius: 999, bgcolor: "#FFFFFF" },
              }}
            />

            <Stack direction="row" spacing={1} justifyContent="center">
              {["الكل", "قيد التوصيل", "مكتملة", "ملغاة"].map((chip) => (
                <Chip
                  key={chip}
                  label={chip}
                  onClick={() => setOrderFilter(chip)}
                  sx={{
                    fontWeight: 700,
                    bgcolor: orderFilter === chip ? "primary.main" : "#FFFFFF", color: orderFilter === chip ? "#FFFFFF" : "#0F172A",
                    border: "1px solid #E2E8F0",
                  }}
                />
              ))}
            </Stack>

            {(() => {
              const renderOrderDetailsBody = (ordData: TrackedOrder) => {
                // Four stages: order accepted, courier assigned and on the way, picked up from the sender, delivered.
                const stageInfo = customerStageInfo(ordData);
                const stageIndex = stageInfo.index;
                const stages = stageInfo.labels.map((label, i) => ({ step: i + 1, label }));
                return (
                  <Box
                    onClick={(e) => e.stopPropagation()}
                    sx={{ pt: 1.5, mt: 1.5, borderTop: "1px solid #E2E8F0" }}
                  >
                    {ordData.opsStatus === "REJECTED" && (
                      <Alert severity="error" sx={{ mb: 1.5, borderRadius: 2 }}>
                        تم رفض الطلب: {ordData.opsNote || ordData.failureReason || "يرجى التواصل مع الدعم"}
                      </Alert>
                    )}

                    {ordData.opsStatus === "APPROVED" && (
                      <Box
                        sx={{
                          bgcolor: "#EEF3FB",
                          borderRadius: "10px",
                          p: 1.5,
                          mb: 1.75,
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <Typography variant="body2" fontWeight={700} color="primary.dark">
                          سعر التوصيل المعتمد
                        </Typography>
                        <Typography variant="h6" fontWeight={800} color="primary">
                          {ordData.feeAmount ?? 20} ₪
                        </Typography>
                      </Box>
                    )}

                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }} spacing={1}>
                      <Stack direction="row" spacing={1.25} alignItems="center">
                        {ordData.courierDisplayName && (
                          <Avatar src={ordData.courierAvatar || undefined} alt={ordData.courierDisplayName} sx={{ width: 48, height: 48 }}>
                            {ordData.courierDisplayName.slice(0, 1)}
                          </Avatar>
                        )}
                      <Box>
                        <Typography variant="body2">
                          <strong>المندوب:</strong>{" "}
                          {ordData.courierDisplayName
                            ? `${ordData.courierDisplayName}${ordData.courierAccept === "PENDING" ? " (بانتظار قبول السائق)" : ""}`
                            : "بانتظار التعيين"}
                        </Typography>
                        {ordData.courierVehicle && (
                          <Typography variant="caption" color="text.secondary" display="block">
                            المركبة: {ordData.courierVehicle}
                          </Typography>
                        )}
                        {ordData.courierPhone && (
                          <Typography variant="caption" color="text.secondary" display="block">
                            جوال المندوب:{" "}
                            <Box
                              component="a"
                              href={`tel:${ordData.courierPhone}`}
                              sx={{ color: "primary.main", fontWeight: 700, textDecoration: "none" }}
                            >
                              {ordData.courierPhone}
                            </Box>
                          </Typography>
                        )}
                      </Box>
                      </Stack>
                      {ordData.courierPhone && (
                        <Button
                          size="small"
                          variant="outlined"
                          href={`tel:${ordData.courierPhone}`}
                          sx={{ borderRadius: 999, flexShrink: 0 }}
                        >
                          اتصال
                        </Button>
                      )}
                    </Stack>

                    {ordData.opsStatus !== "REJECTED" && (
                      <Box
                        sx={{
                          bgcolor: "#F8FAFC",
                          border: "1px solid #E2E8F0",
                          borderRadius: "10px",
                          p: 1.5,
                          mb: 1.5,
                        }}
                      >
                        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.25 }}>
                          <Typography variant="caption" fontWeight={800}>
                            مراحل التوصيل
                          </Typography>
                          <Typography variant="caption" fontWeight={800} color="primary">
                            {Math.min(100, Math.round((stageIndex / stages.length) * 100))}%
                          </Typography>
                        </Stack>
                        <Stepper
                          activeStep={stageIndex}
                          alternativeLabel
                          sx={{
                            "& .MuiStepLabel-label": {
                              fontSize: "0.68rem",
                              fontWeight: 700,
                              mt: 0.5,
                            },
                            "& .MuiStepIcon-root": {
                              fontSize: 20,
                            },
                            "& .MuiStepConnector-root.Mui-active .MuiStepConnector-line, & .MuiStepConnector-root.Mui-completed .MuiStepConnector-line": {
                              borderColor: "#1241B0",
                            },
                          }}
                        >
                          {stages.map((s) => (
                            <Step key={s.step} completed={stageIndex >= s.step}>
                              <StepLabel>{s.label}</StepLabel>
                            </Step>
                          ))}
                        </Stepper>
                      </Box>
                    )}

                    {ordData.cancelRequest && ordData.status !== "CANCELLED" && (
                      <Typography variant="caption" color="warning.main" fontWeight={700} textAlign="center">
                        {ordData.cancelRequest === "PENDING" ? "طلب الإلغاء قيد مراجعة العمليات" : "تعذر قبول طلب الإلغاء"}
                      </Typography>
                    )}

                    {customer && tracked && (ordData.opsStatus ?? "PENDING") === "PENDING" &&
                      (ordData.status === "CREATED" || ordData.status === "AWAITING_COURIER_ASSIGNMENT") && (
                      <Button
                        fullWidth
                        variant="outlined"
                        size="small"
                        onClick={() => setAddressOpen(true)}
                        sx={{ borderRadius: 999, fontWeight: 700, mb: 1.25 }}
                      >
                        تعديل العناوين (من / إلى)
                      </Button>
                    )}

                    {!ordData.cancelRequest &&
                      ordData.opsStatus !== "REJECTED" &&
                      (ordData.courierAccept === "ACCEPTED" ||
                        ["PARCEL_PICKED_UP", "OUT_FOR_DELIVERY"].includes(ordData.status)) &&
                      ordData.status !== "DELIVERED" &&
                      ordData.status !== "CANCELLED" && (
                      <Alert severity="info" sx={{ borderRadius: 2, mb: 1 }}>
                        المندوب في الطريق إليك. للإلغاء اتصل بالدعم الفني:{" "}
                        {paymentSettings.supportPhone ? (
                          <Box component="a" href={`tel:${paymentSettings.supportPhone}`} dir="ltr" sx={{ fontWeight: 800 }}>
                            {paymentSettings.supportPhone}
                          </Box>
                        ) : (
                          "سيتم توفير الرقم قريباً"
                        )}
                      </Alert>
                    )}

                    {!ordData.cancelRequest &&
                      ordData.opsStatus !== "REJECTED" &&
                      ["CREATED", "AWAITING_COURIER_ASSIGNMENT", "COURIER_ASSIGNED"].includes(ordData.status) &&
                      ordData.courierAccept !== "ACCEPTED" && (
                      <Button
                        fullWidth
                        variant="outlined"
                        color="error"
                        size="small"
                        onClick={handleCancelTrackedOrder}
                        sx={{ borderRadius: 999, fontWeight: 700 }}
                      >
                        {ordData.opsStatus === "APPROVED" ? "طلب إلغاء الطلب" : "إلغاء الطلب"}
                      </Button>
                    )}

                    {ordData.status === "DELIVERED" && customer && (() => {
                      const own = recentOrders.find((o) => o.orderId === ordData.orderId);
                      if (!own) return null;
                      return (
                        <Box sx={{ mb: 1.25 }}>
                          {own.rating ? (
                            <Alert severity="success">شكراً، وصلنا تقييمك لهذا الطلب.</Alert>
                          ) : (
                            <RateOrder orderId={ordData.orderId} courierName={own.assignedCourierName} onRated={() => void refreshOrders()} />
                          )}
                        </Box>
                      );
                    })()}

                    {ordData.status === "DELIVERED" && (
                      <Button
                        fullWidth
                        variant="outlined"
                        color="primary"
                        size="small"
                        onClick={(e) => {
                          e.stopPropagation();
                          setParcelComplaintOrder({
                            orderId: ordData.orderId,
                            parcelBrief: ordData.parcelBrief,
                          });
                          setParcelComplaintMessage("");
                          setParcelComplaintOpen(true);
                        }}
                        sx={{ borderRadius: 999, fontWeight: 700 }}
                      >
                        تقديم شكوى أو ملاحظة على الطرد
                      </Button>
                    )}
                  </Box>
                );
              };

              const filteredRecent = recentOrders.filter((ord) => {
                const q = trackNumber.trim().toLowerCase();
                const matchesSearch =
                  !q ||
                  ord.trackingNumber.toLowerCase().includes(q) ||
                  ord.parcelBrief.toLowerCase().includes(q);
                if (!matchesSearch) return false;
                const isCancelledOrFailed =
                  ord.status === "CANCELLED" ||
                  ord.status === "DELIVERY_FAILED" ||
                  ord.opsStatus === "REJECTED";
                if (orderFilter === "مكتملة") return ord.status === "DELIVERED";
                if (orderFilter === "ملغاة") return isCancelledOrFailed;
                if (orderFilter === "قيد التوصيل") {
                  return ord.status !== "DELIVERED" && !isCancelledOrFailed;
                }
                return true;
              });

              const showStandaloneTracked =
                Boolean(tracked) && !filteredRecent.some((o) => o.orderId === tracked?.orderId);

              return (
                <>
                  {showStandaloneTracked && tracked && (
                    <Card
                      onClick={() => setTracked(null)}
                      sx={{ borderRadius: "12px", cursor: "pointer", border: "1.5px solid #1241B0" }}
                    >
                      <CardContent sx={{ p: 1.75, "&:last-child": { pb: 1.75 } }}>
                        <Stack direction="row" justifyContent="space-between" alignItems="center">
                          <Typography fontWeight={800}>{tracked.parcelBrief || "تفاصيل الطرد"}</Typography>
                          <Chip
                            size="small"
                            label={
                              tracked.opsStatus === "REJECTED"
                                ? "تم رفض الطلب"
                                : tracked.opsStatus === "APPROVED"
                                  ? "تمت الموافقة"
                                  : "بانتظار الموافقة"
                            }
                            color={
                              tracked.opsStatus === "REJECTED"
                                ? "error"
                                : tracked.opsStatus === "APPROVED"
                                  ? "primary"
                                  : "warning"
                            }
                          />
                        </Stack>
                        {renderOrderDetailsBody(tracked)}
                      </CardContent>
                    </Card>
                  )}

                  {filteredRecent.length > 0 ? (
                    <Stack spacing={1.25}>
                      {filteredRecent.map((ord) => {
                        const isExpanded = tracked?.orderId === ord.orderId;
                        return (
                          <Card
                            key={ord.orderId}
                            onClick={() => {
                              if (isExpanded) {
                                setTracked(null);
                              } else {
                                setTracked({
                                  orderId: ord.orderId,
                                  trackingNumber: ord.trackingNumber,
                                  parcelBrief: ord.parcelBrief,
                                  status: ord.status,
                                  courierDisplayName: ord.assignedCourierName ?? null,
                                  courierPhone: ord.assignedCourierPhone ?? null,
                    courierAvatar: ord.assignedCourierAvatar ?? null,
                    courierVehicle: ord.assignedCourierVehicle ?? null,
                    sortingStage: ord.sortingStage ?? null,
                    serviceType: ord.serviceType,
                                  feeAmount: ord.quote?.feeAmount,
                                  opsStatus: ord.opsStatus ?? "PENDING",
                                  opsNote: ord.opsNote ?? null,
                                  courierAccept: ord.courierAccept ?? "NONE",
                                  failureReason: ord.failureReason ?? null,
                                  cancelRequest: ord.cancelRequest ?? null,
                                  etaMinutes: ord.etaMinutes ?? null,
                                  etaSetAt: ord.etaSetAt ?? null,
                                  sender: ord.sender,
                                  recipient: ord.recipient,
                                  createdAt: ord.createdAt,
                                  timeline: ord.timeline ?? [],
                                });
                              }
                            }}
                            sx={{
                              borderRadius: "12px",
                              cursor: "pointer",
                              border: isExpanded ? "1.5px solid #1241B0" : "1px solid #E2E8F0",
                            }}
                          >
                            <CardContent sx={{ p: 1.75, "&:last-child": { pb: 1.75 } }}>
                              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.5 }}>
                                <Typography fontWeight={800} noWrap sx={{ minWidth: 0, flex: 1, ml: 1 }}>
                                  {ord.parcelBrief}
                                </Typography>
                                <Chip
                                  size="small"
                                  label={
                                    ord.opsStatus === "REJECTED" || ord.status === "CANCELLED"
                                      ? "ملغي / مرفوض"
                                      : customerStageInfo(ord).chip
                                  }
                                  color={
                                    ord.status === "DELIVERED"
                                      ? "success"
                                      : ord.opsStatus === "REJECTED" || ord.status === "CANCELLED"
                                        ? "error"
                                        : ord.opsStatus === "APPROVED"
                                          ? "primary"
                                          : "warning"
                                  }
                                />
                              </Stack>
                              <Typography variant="body2" color="text.secondary" noWrap>
                                من {ord.sender?.address?.area || "—"} إلى {ord.recipient?.address?.area || "—"}
                              </Typography>
                              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 0.75 }}>
                                <Stack direction="row" spacing={1} alignItems="center">
                                  <Typography variant="caption" color="primary" fontWeight={700}>
                                    {ord.quote?.feeAmount ?? 20} ₪
                                  </Typography>
                                </Stack>
                                <Typography variant="caption" color="text.secondary">
                                  {isExpanded ? "اضغط للإغلاق ▲" : "اضغط لمتابعة مراحل التوصيل ▼"}
                                </Typography>
                              </Stack>

                              <Collapse in={isExpanded} timeout="auto" unmountOnExit>
                                {tracked && renderOrderDetailsBody(tracked)}
                              </Collapse>
                            </CardContent>
                          </Card>
                        );
                      })}
                    </Stack>
                  ) : !showStandaloneTracked ? (
                <Box sx={{ textAlign: "center", py: 5 }}>
                  {/* 3D Cardboard Parcel SVG matching Login Screen style */}
                  <svg width="140" height="130" viewBox="0 0 140 130" fill="none" aria-hidden="true">
                    <defs>
                      <linearGradient id="emptyBoxTop" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#F7CF9A" />
                        <stop offset="100%" stopColor="#EBB778" />
                      </linearGradient>
                      <linearGradient id="emptyBoxFront" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#F2C083" />
                        <stop offset="100%" stopColor="#E2A45E" />
                      </linearGradient>
                      <linearGradient id="emptyBoxSide" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#DA9952" />
                        <stop offset="100%" stopColor="#C5823B" />
                      </linearGradient>
                      <radialGradient id="emptyParcelShadow" cx="50%" cy="50%" r="50%">
                        <stop offset="0%" stopColor="#1E3A8A" stopOpacity="0.2" />
                        <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0" />
                      </radialGradient>
                    </defs>
                    <circle cx="70" cy="64" r="48" fill="#EBF1FC" />
                    <ellipse cx="70" cy="108" rx="42" ry="7" fill="url(#emptyParcelShadow)" />
                    {/* 3D Parcel Box */}
                    <polygon points="34,42 74,35 104,41 64,48" fill="url(#emptyBoxTop)" />
                    <polygon points="34,42 76,47 76,105 34,101" fill="url(#emptyBoxFront)" />
                    <polygon points="76,47 104,41 104,98 76,105" fill="url(#emptyBoxSide)" />
                    {/* Blue Packing Tape */}
                    <polygon points="52,39 63,37.5 87,42 76,44" fill="#2146B3" opacity="0.92" />
                    <polygon points="50,44 60,45 60,57 50,56" fill="#2146B3" />
                    {/* White Shipping Label on Right Side */}
                    <polygon points="82,57 98,53.5 98,67 82,70.5" fill="#FFFFFF" opacity="0.92" />
                    <line x1="85" y1="61" x2="95" y2="58.5" stroke="#2146B3" strokeWidth="1.2" />
                    <line x1="85" y1="65" x2="94" y2="63" stroke="#64748B" strokeWidth="1" />
                    {/* BATKA Logo on Parcel */}
                    <image
                      href="/batka-logo-blue.png"
                      x="39"
                      y="60"
                      width="32"
                      height="22"
                      preserveAspectRatio="xMidYMid meet"
                    />
                    {/* Fragile & This Way Up Icons */}
                    <g transform="translate(55, 89)" stroke="#4A2E12" strokeWidth="0.9" fill="none" opacity="0.72">
                      <rect x="0" y="0" width="7.5" height="8.5" rx="1" />
                      <path d="M2.2 2 H5.3 L4.6 4.2 C4.4 4.8 3.1 4.8 2.9 4.2 Z" />
                      <line x1="3.75" y1="4.6" x2="3.75" y2="6.6" />
                      <rect x="9.5" y="0" width="7.5" height="8.5" rx="1" />
                      <path d="M12 6 V2.5 M12 2.5 L11 3.5 M12 2.5 L13 3.5" />
                      <path d="M14.8 6 V2.5 M14.8 2.5 L13.8 3.5 M14.8 2.5 L15.8 3.5" />
                    </g>
                  </svg>
                  <Typography variant="h6" fontWeight={800} sx={{ mt: 1 }}>
                    لا توجد طلبات محددة
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                    أرسل طردك الأول أو ابحث برقم التتبع بالأعلى.
                  </Typography>
                  <Button
                    fullWidth
                    size="large"
                    variant="contained"
                    color="primary"
                    onClick={() => setTab("send")}
                    sx={{ py: 1.35, borderRadius: 999, fontWeight: 800 }}
                  >
                    إرسال طرد الآن
                  </Button>
                </Box>
                  ) : null}
                </>
              );
            })()}
          </Stack>
        )}

        {/* SCREEN 4: MORE / PROFILE (Image 3 Exact Layout) */}
        {tab === "more" && (
          <Stack spacing={2.5}>
            <Typography variant="h6" fontWeight={800} align="center">
              المزيد
            </Typography>

            <Card
              sx={{
                borderRadius: 4,
                border: "none",
                bgcolor: "#1241B0",
                color: "#FFFFFF",
              }}
            >
              <CardContent sx={{ p: 2.75 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <ProfileAvatar url={avatarUrl} fallback={senderName.trim().slice(0, 2) || "ب"} />
                    <Box>
                      <Typography variant="caption" sx={{ opacity: 0.85 }}>
                        ملفي الشخصي
                      </Typography>
                      <Typography variant="subtitle1" fontWeight={800}>
                        {senderName}
                      </Typography>
                      <Typography variant="caption" sx={{ opacity: 0.9, display: "block" }}>
                        {senderPhone || "مستخدم زائر"}
                      </Typography>
                      {customer?.address && (
                        <Typography variant="caption" sx={{ opacity: 0.85, display: "block" }}>
                          {customer.address.area} — {customer.address.details}
                        </Typography>
                      )}
                    </Box>
                  </Stack>
                  <Button
                    size="small"
                    onClick={() => {
                      setEditName(senderName);
                      setEditArea(customer?.address?.area ?? pickupArea?.label ?? "");
                      setEditDetails(customer?.address?.details ?? pickupDetails ?? "");
                      setEditProfileOpen(true);
                    }}
                    sx={{ color: "#FFFFFF", minWidth: "auto", p: 0.5 }}
                  >
                    <Stack alignItems="center" spacing={0.25}>
                      <EditIcon fontSize="small" />
                      <Typography variant="caption">تعديل</Typography>
                    </Stack>
                  </Button>
                </Stack>
              </CardContent>
            </Card>

            <List sx={{ p: 0 }}>
              {[
                { label: "عناويني المحفوظة", icon: <LocationIcon color="primary" />, onClick: () => setSavedAddressesOpen(true) },
                { label: "الإعدادات", icon: <SettingsIcon color="primary" />, onClick: () => setEditProfileOpen(true) },
                { label: "الدعم الفني والشكاوى", icon: <SupportIcon color="primary" />, onClick: () => setSupportOpen(true) },
              ].map((row) => (
                <ListItemButton key={row.label} onClick={row.onClick} sx={{ py: 1.4, borderRadius: 3 }}>
                  <ListItemIcon sx={{ minWidth: 48 }}>
                    <Box sx={{ width: 38, height: 38, borderRadius: "50%", bgcolor: "#EEF3FB", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      {row.icon}
                    </Box>
                  </ListItemIcon>
                  <ListItemText primary={<Typography fontWeight={700}>{row.label}</Typography>} />
                  <ChevronLeftIcon color="action" />
                </ListItemButton>
              ))}
            </List>

            <Stack spacing={1.25}>
              <Button
                fullWidth
                variant="outlined"
                color="error"
                startIcon={<LogoutIcon />}
                onClick={() => {
                  if (onLogout) {
                    onLogout();
                  } else {
                    window.location.assign("/");
                  }
                }}
                sx={{ borderRadius: 3, py: 1.25, bgcolor: "#FFFFFF" }}
              >
                تسجيل الخروج
              </Button>
            </Stack>
          </Stack>
        )}
      </Container>

      {/* Floating Pill Bottom Navigation (Exact style from Images 1-3) */}
      {/* Floating Pill Bottom Navigation */}
      <Paper
        elevation={0}
        sx={{
          position: "fixed",
          bottom: 14,
          left: "50%",
          transform: "translateX(-50%)",
          width: "min(408px, calc(100% - 28px))",
          borderRadius: 999,
          px: 1.5,
          py: 0.85,
          display: "flex",
          justifyContent: "space-around",
          alignItems: "center",
          bgcolor: "#FFFFFF",
          border: "1px solid #E2E8F0",
          boxShadow: "0 10px 28px rgba(15, 23, 42, 0.12)",
          zIndex: 30,
        }}
      >
        {[
          { key: "home" as const, label: "الرئيسية", icon: <HomeIcon /> },
          { key: "send" as const, label: "إرسال", icon: <AddIcon /> },
          { key: "orders" as const, label: "طلباتي", icon: <OrdersIcon /> },
          { key: "more" as const, label: "المزيد", icon: <MoreIcon /> },
        ].map((nav) => {
          const active = tab === nav.key;
          return (
            <Box
              key={nav.key}
              onClick={() => setTab(nav.key)}
              sx={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                cursor: "pointer",
                minWidth: 56,
              }}
            >
              <Box
                sx={{
                  width: 40,
                  height: 40,
                  borderRadius: "50%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  bgcolor: active ? "primary.main" : "transparent",
                  color: active ? "#FFFFFF" : "#334155",
                  transition: "all 0.2s ease",
                }}
              >
                {nav.icon}
              </Box>
              <Typography
                variant="caption"
                fontWeight={active ? 800 : 600}
                sx={{ mt: 0.25, color: active ? "#0F172A" : "#334155" }}
              >
                {nav.label}
              </Typography>
            </Box>
          );
        })}
      </Paper>

      {/* Bottom Sheet: Area Picker (Image 5 exact layout) */}
      <Drawer
        anchor="bottom"
        open={areaSheetFor !== null}
        onClose={() => setAreaSheetFor(null)}
        PaperProps={{
          sx: {
            maxWidth: 440,
            mx: "auto",
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            p: 2.5,
            maxHeight: "78vh",
            scrollbarWidth: "none",
            msOverflowStyle: "none",
            "&::-webkit-scrollbar": { display: "none" },
          },
        }}
      >
        <Box sx={{ width: 40, height: 4, bgcolor: "#CBD5E1", borderRadius: 2, mx: "auto", mb: 2 }} />
        <Typography variant="h6" fontWeight={800}>
          {areaSheetFor === "pickup" ? "منطقة الاستلام" : "منطقة التسليم"}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ mb: 1.5, display: "block" }}>
          تختلف التسعيرة حسب المنطقة
        </Typography>
        <TextField
          fullWidth
          size="small"
          placeholder="ابحث عن منطقتك أو حيّك..."
          value={areaSearch}
          onChange={(e) => setAreaSearch(e.target.value)}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" />
              </InputAdornment>
            ),
            sx: { borderRadius: "10px" },
          }}
          sx={{ mb: 1.5 }}
        />
        <List
          sx={{
            overflowY: "auto",
            scrollbarWidth: "none",
            msOverflowStyle: "none",
            "&::-webkit-scrollbar": { display: "none" },
          }}
        >
          {areaSheetFor === "delivery" && orderDirection === "PICKUP" && customer?.address?.area && (
            <ListItemButton
              onClick={applySavedAddress}
              sx={{ borderRadius: "10px", mb: 1, border: "1px solid #1241B0", py: 1.25 }}
            >
              <ListItemIcon sx={{ minWidth: 36 }}>
                <LocationIcon color="primary" fontSize="small" />
              </ListItemIcon>
              <ListItemText
                primary={<Typography fontWeight={700}>التسليم إليك (موقعك المحفوظ)</Typography>}
                secondary={`${customer.address.area}${customer.address.details ? ` — ${customer.address.details}` : ""}`}
              />
            </ListItemButton>
          )}
          {filteredAreas.map((area) => (
            <ListItemButton
              key={area.label}
              onClick={() => selectAreaAndPromptDetails(area)}
              sx={{ borderRadius: "10px", mb: 1, border: "1px solid #E2E8F0", py: 1.25 }}
            >
              <ListItemIcon sx={{ minWidth: 36 }}>
                <LocationIcon color="primary" fontSize="small" />
              </ListItemIcon>
              <ListItemText
                primary={<Typography fontWeight={600}>{area.label}</Typography>}
                secondary={(() => {
                  // With the other end already chosen, every area shows what the delivery costs.
                  const other = areaSheetFor === "delivery" ? pickupArea : deliveryArea;
                  if (!other) return undefined;
                  const price = zonePrice(availableZones, zoneRules, other.label, area.label, serviceType === "EXPRESS");
                  return price === null ? undefined : `رسوم التوصيل: ${price} ₪`;
                })()}
              />
            </ListItemButton>
          ))}
        </List>
      </Drawer>

      {/* Bottom Sheet: Address Details (Image 4 exact layout) */}
      <Drawer
        anchor="bottom"
        open={detailsSheetFor !== null}
        onClose={() => setDetailsSheetFor(null)}
        PaperProps={{
          sx: {
            maxWidth: 440,
            mx: "auto",
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            p: 2.5,
          },
        }}
      >
        <Box sx={{ width: 40, height: 4, bgcolor: "#CBD5E1", borderRadius: 2, mx: "auto", mb: 2 }} />
        <Typography variant="h6" fontWeight={800} gutterBottom>
          تفاصيل العنوان
        </Typography>
        <TextField
          fullWidth
          multiline
          rows={3}
          placeholder="مثال: شارع النصر، عمارة الأمل، الطابق الثاني، بجانب صيدلية الشفاء"
          value={tempDetails}
          onChange={(e) => setTempDetails(e.target.value.slice(0, 200))}
          helperText={`${tempDetails.length}/200`}
          sx={{ mb: 2, "& .MuiOutlinedInput-root": { borderRadius: 3 } }}
        />
        <Button
          fullWidth
          variant="contained"
          color="primary"
          onClick={saveDetailsSheet}
          sx={{ borderRadius: 999, py: 1.25, fontWeight: 700 }}
        >
          حفظ تفاصيل العنوان
        </Button>
      </Drawer>

      {/* Bottom Sheet: Edit Customer Profile */}
      <Drawer
        anchor="bottom"
        open={editProfileOpen}
        onClose={() => setEditProfileOpen(false)}
        PaperProps={{
          sx: {
            maxWidth: 440,
            mx: "auto",
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            p: 2.5,
          },
        }}
      >
        <Box sx={{ width: 40, height: 4, bgcolor: "#CBD5E1", borderRadius: 2, mx: "auto", mb: 2 }} />
        <Typography variant="h6" fontWeight={800} gutterBottom>
          تعديل الملف الشخصي
        </Typography>
        {customer && (
          <ProfilePhotoEditor
            url={avatarUrl}
            fallback={senderName.trim().slice(0, 2) || "ب"}
            onChange={setAvatarUrl}
            onError={(message) => showDialog({ kind: "error", title: "تعذر حفظ الصورة", message })}
          />
        )}
        <Stack spacing={1.5} sx={{ mb: 2 }}>
          <TextField
            fullWidth
            label="الاسم الكامل"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
          />
          <TextField
            fullWidth
            label="المنطقة / الحي"
            value={editArea}
            onChange={(e) => setEditArea(e.target.value)}
          />
          <TextField
            fullWidth
            label="العنوان التفصيلي"
            value={editDetails}
            onChange={(e) => setEditDetails(e.target.value)}
          />
          <TextField
            fullWidth
            type="password"
            label="كلمة المرور الجديدة (اختياري)"
            placeholder="اتركه فارغاً للإبقاء على كلمة المرور الحالية"
            value={editPassword}
            onChange={(e) => setEditPassword(e.target.value)}
          />
          <Box
            sx={{
              p: 1.5,
              borderRadius: 2.5,
              border: "1px solid #E2E8F0",
              bgcolor: "#F8FAFC",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 1.5,
            }}
          >
            <Box>
              <Typography variant="subtitle2" fontWeight={700}>
                تلقي الإشعارات الفورية
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {pushPermission === "granted"
                  ? "مفعّلة — ستصلك إشعارات الطلبات مباشرة"
                  : "غير مفعّلة — اضغط للموافقة على تلقي الإشعارات"}
              </Typography>
            </Box>
            <Switch
              checked={pushPermission === "granted"}
              onChange={() => {
                if (pushPermission !== "granted") {
                  void requestPushPermission();
                } else {
                  showToast("تم تفعيل الإشعارات من إعدادات المتصفح", "info");
                }
              }}
            />
          </Box>
        </Stack>
        <Button
          fullWidth
          variant="contained"
          color="primary"
          onClick={handleSaveProfile}
          sx={{ borderRadius: 999, py: 1.25, fontWeight: 700 }}
        >
          حفظ التعديلات
        </Button>
      </Drawer>

      {/* Bottom Sheet: Technical Support & Complaints */}
      <Drawer
        anchor="bottom"
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
        PaperProps={{
          sx: {
            maxWidth: 440,
            mx: "auto",
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            p: 2.5,
          },
        }}
      >
        <Box sx={{ width: 40, height: 4, bgcolor: "#CBD5E1", borderRadius: 2, mx: "auto", mb: 2 }} />
        <Typography variant="h6" fontWeight={800} gutterBottom>
          الدعم الفني والشكاوى
        </Typography>
        <Stack spacing={1.5} sx={{ mb: 2 }}>
          <Box sx={{ bgcolor: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 2, p: 1.5 }}>
            <Typography variant="caption" color="text.secondary" display="block">
              مقدّم الشكوى: <strong>{senderName}</strong> {senderPhone ? `(${senderPhone})` : ""}
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block">
              شكوى أو بلاغ عام عن مشكلة أو خلل في الخدمة أو التطبيق
            </Typography>
          </Box>
          <FormControl fullWidth size="small">
            <InputLabel id="support-category-label">نوع المشكلة</InputLabel>
            <Select
              labelId="support-category-label"
              label="نوع المشكلة"
              value={supportCategory}
              onChange={(e) => setSupportCategory(e.target.value)}
            >
              <MenuItem value="مشكلة تقنية أو خلل في التطبيق">مشكلة تقنية أو خلل في التطبيق</MenuItem>
              <MenuItem value="تأخر أو مشكلة في التوصيل">تأخر أو مشكلة في التوصيل</MenuItem>
              <MenuItem value="مشكلة في الدفع أو الأسعار">مشكلة في الدفع أو الأسعار</MenuItem>
              <MenuItem value="تعامل المندوب أو الخدمة">تعامل المندوب أو الخدمة</MenuItem>
              <MenuItem value="اقتراح أو استفسار عام">اقتراح أو استفسار عام</MenuItem>
              <MenuItem value="أخرى">أخرى</MenuItem>
            </Select>
          </FormControl>
          <TextField
            fullWidth
            multiline
            rows={3}
            label="اكتب تفاصيل المشكلة أو الشكوى"
            value={supportMessage}
            onChange={(e) => setSupportMessage(e.target.value)}
          />
        </Stack>
        <Button
          fullWidth
          variant="contained"
          color="primary"
          onClick={handleSubmitSupport}
          sx={{ borderRadius: 999, py: 1.25, fontWeight: 700 }}
        >
          إرسال الشكوى
        </Button>
      </Drawer>

      {/* Bottom Sheet: Parcel Complaint / Note after Delivery */}
      <Drawer
        anchor="bottom"
        open={parcelComplaintOpen}
        onClose={() => setParcelComplaintOpen(false)}
        PaperProps={{
          sx: {
            maxWidth: 440,
            mx: "auto",
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            p: 2.5,
          },
        }}
      >
        <Box sx={{ width: 40, height: 4, bgcolor: "#CBD5E1", borderRadius: 2, mx: "auto", mb: 2 }} />
        <Typography variant="h6" fontWeight={800} gutterBottom>
          شكوى أو ملاحظة على الطرد
        </Typography>
        <Stack spacing={1.5} sx={{ mb: 2 }}>
          <Box sx={{ bgcolor: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 2, p: 1.5 }}>
            <Typography variant="caption" color="text.secondary" display="block">
              الطرد: <strong>{parcelComplaintOrder?.parcelBrief || "طرد مُسلّم"}</strong>
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block">
              ستصل الملاحظة مباشرة إلى الإدارة وفريق العمليات لمتابعتها.
            </Typography>
          </Box>
          <TextField
            fullWidth
            multiline
            rows={3}
            label="اكتب الشكوى أو الملاحظة حول الطرد"
            value={parcelComplaintMessage}
            onChange={(e) => setParcelComplaintMessage(e.target.value)}
          />
        </Stack>
        <Button
          fullWidth
          variant="contained"
          color="primary"
          onClick={handleSubmitParcelComplaint}
          sx={{ borderRadius: 999, py: 1.25, fontWeight: 700 }}
        >
          إرسال الملاحظة
        </Button>
      </Drawer>

      {/* Bottom Sheet: Notification History */}
      <Drawer
        anchor="bottom"
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        PaperProps={{
          sx: {
            maxWidth: 440,
            mx: "auto",
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            p: 2.5,
            maxHeight: "75vh",
          },
        }}
      >
        <Box sx={{ width: 40, height: 4, bgcolor: "#CBD5E1", borderRadius: 2, mx: "auto", mb: 2 }} />
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
          <Typography variant="h6" fontWeight={800}>
            الإشعارات ({notifications.length})
          </Typography>
          {pushPermission !== "granted" && (
            <Button
              size="small"
              variant="outlined"
              onClick={() => void requestPushPermission()}
              sx={{ borderRadius: 999, fontWeight: 700 }}
            >
              تفعيل Push
            </Button>
          )}
        </Stack>

        {notifications.length === 0 ? (
          <Box sx={{ textAlign: "center", py: 4 }}>
            <BellIcon color="disabled" sx={{ fontSize: 40, mb: 1 }} />
            <Typography variant="body2" color="text.secondary">
              لا توجد إشعارات واردة حتى الآن.
            </Typography>
          </Box>
        ) : (
          <List sx={{ overflowY: "auto", p: 0 }}>
            {notifications.map((ntf) => (
              <ListItemButton
                key={ntf.id}
                onClick={() => {
                  if (ntf.trackingNumber) {
                    setTab("orders");
                    void handleTrack(ntf.trackingNumber);
                    setNotificationsOpen(false);
                  }
                }}
                sx={{
                  borderRadius: 2.5,
                  mb: 1,
                  border: "1px solid #E2E8F0",
                  bgcolor: "#F8FAFC",
                  alignItems: "flex-start",
                  flexDirection: "column",
                  gap: 0.5,
                }}
              >
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ width: "100%" }}>
                  <Typography variant="subtitle2" fontWeight={800} color="primary">
                    {ntf.titleAr}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {new Date(ntf.createdAt).toLocaleTimeString("ar-EG", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </Typography>
                </Stack>
                <Typography variant="body2" color="text.secondary">
                  {ntf.bodyAr}
                </Typography>
              </ListItemButton>
            ))}
          </List>
        )}
      </Drawer>

      {/* Bottom Sheet: Saved Addresses from Completed Orders */}
      <Drawer
        anchor="bottom"
        open={savedAddressesOpen}
        onClose={() => setSavedAddressesOpen(false)}
        PaperProps={{
          sx: {
            maxWidth: 440,
            mx: "auto",
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            p: 2.5,
            maxHeight: "75vh",
          },
        }}
      >
        <Box sx={{ width: 40, height: 4, bgcolor: "#CBD5E1", borderRadius: 2, mx: "auto", mb: 2 }} />
        <Typography variant="h6" fontWeight={800} gutterBottom>
          عناويني المحفوظة (الطلبات المكتملة)
        </Typography>
        {(() => {
          const completed = recentOrders.filter((o) => o.status === "DELIVERED");
          if (completed.length === 0) {
            return (
              <Box sx={{ textAlign: "center", py: 4 }}>
                <LocationIcon color="disabled" sx={{ fontSize: 40, mb: 1 }} />
                <Typography variant="body2" color="text.secondary">
                  لا توجد طلبات مكتملة محفوظة بعد.
                </Typography>
              </Box>
            );
          }
          return (
            <Stack spacing={1.25} sx={{ overflowY: "auto" }}>
              {completed.map((ord) => (
                <Card
                  key={ord.orderId}
                  variant="outlined"
                  sx={{ borderRadius: 2.5, bgcolor: "#F8FAFC", borderColor: "#E2E8F0" }}
                >
                  <CardContent sx={{ p: 1.75, "&:last-child": { pb: 1.75 } }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                      <Typography variant="subtitle2" fontWeight={800} color="primary">
                        {ord.parcelBrief}
                      </Typography>
                      <Chip size="small" label="تم التسليم" color="success" variant="outlined" />
                    </Stack>
                    <Typography variant="body2" color="text.secondary">
                      <strong>من:</strong> {ord.sender?.address?.area || "—"}
                      {ord.sender?.address?.details ? ` (${ord.sender.address.details})` : ""}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      <strong>إلى:</strong> {ord.recipient?.address?.area || "—"}
                      {ord.recipient?.address?.details ? ` (${ord.recipient.address.details})` : ""}
                    </Typography>
                  </CardContent>
                </Card>
              ))}
            </Stack>
          );
        })()}
      </Drawer>
      <Dialog open={Boolean(orderToRate)} onClose={() => orderToRate && stopAsking(orderToRate.orderId)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>كيف كانت التجربة؟</DialogTitle>
        <DialogContent>
          {orderToRate && (
            <Stack spacing={1.5}>
              {/* What was sent and to whom says more than a tracking number. */}
              <Box>
                <Typography variant="body1" fontWeight={700}>
                  تم تسليم طردك: {orderToRate.parcelBrief}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {[
                    orderToRate.recipient?.phone === customer?.phone
                      ? "إليك"
                      : orderToRate.recipient?.name && `إلى ${orderToRate.recipient.name}`,
                    orderToRate.recipient?.address?.area,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Typography>
              </Box>
              <RateOrder
                key={orderToRate.orderId}
                orderId={orderToRate.orderId}
                courierName={orderToRate.assignedCourierName}
                onRated={() => void refreshOrders()}
              />
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => orderToRate && stopAsking(orderToRate.orderId)}>لاحقاً</Button>
        </DialogActions>
      </Dialog>

      {tracked && (
        <AddressChangeDialog
          open={addressOpen}
          orderId={tracked.orderId}
          pickup={tracked.sender?.address ?? {}}
          delivery={tracked.recipient?.address ?? {}}
          areas={availableZones}
          onClose={() => setAddressOpen(false)}
          onDone={(ok, message) => {
            setAddressOpen(false);
            showDialog({ kind: ok ? "success" : "error", title: ok ? "تم" : "تعذر تعديل العنوان", message });
            void handleTrack(tracked.trackingNumber);
          }}
        />
      )}
    </Box>
  );
}
