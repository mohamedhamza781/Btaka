import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  FormControl,
  Grid2,
  InputAdornment,
  InputLabel,
  LinearProgress,
  MenuItem,
  Select,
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
import {
  AddCircleOutline as AddCircleOutlineIcon,
  ChatBubbleOutline as ChatIcon,
  CheckCircleOutline as ReadyIcon,
  CloudUploadOutlined as UploadIcon,
  Inventory2Outlined as Inventory2Icon,
  LocalShippingOutlined as ShippingIcon,
  Schedule as PendingIcon,
  Search as SearchIcon,
} from "@mui/icons-material";
import { DashboardShell } from "../../components/DashboardShell.tsx";
import { KpiGrid, KpiStatCard } from "../../components/KpiStatCard.tsx";
import { CurrencyText, TableActionsCell } from "../../components/TablePrimitives.tsx";
import { useNotify } from "../../components/NotificationProvider.tsx";
import { readReceiptFileAsDataUrl } from "../../utils/imageReceipt.ts";
import type { StaffAuthPayload } from "../auth/LoginView.tsx";
import { TransferDetails } from "../../components/TransferDetails.tsx";
import { InstallAppPrompt } from "../../components/InstallAppPrompt.tsx";
import { orderStatusLabel } from "../../utils/labels.ts";
import { etaRemainingMs, formatCountdown } from "../../utils/eta.ts";
import { AttachmentLink } from "../../components/MerchantInbox.tsx";
import { useOutbox } from "../../hooks/useOutbox.ts";
import { useOnline } from "../../hooks/useOnline.ts";
import { PendingOrders } from "../../components/PendingOrders.tsx";
import { sendOrder } from "../../utils/outbox.ts";
import { useLiveRefresh } from "../../hooks/useLiveRefresh.ts";
import { useRealtimeNotifications } from "../../hooks/useRealtimeNotifications.ts";

interface MerchantOrderItem {
  orderId: string;
  trackingNumber: string;
  customer: { name: string; phone: string };
  status: string;
  serviceType?: "STANDARD" | "EXPRESS";
  sortingStage?: string | null;
  etaMinutes?: number | null;
  etaSetAt?: string | null;
  readinessStatus: "READY_FOR_PICKUP" | "NEEDS_PREPARATION";
  feeAmount: number;
  parcelValue?: number;
  returnStage?: string | null;
  returnNote?: string | null;
  feePayer: string;
  assignedCourier: { name: string; phone: string } | null;
}

interface ChatMessage {
  id: string;
  sender: "MERCHANT" | "ADMIN";
  text: string;
  at: string;
  hasAttachment?: boolean;
}

/** One more person in the same order (Story 30). */
interface ExtraParcel {
  key: string;
  value: string;
  name: string;
  phone: string;
  area: string;
  details: string;
  brief: string;
}

export function MerchantView({ merchant }: { merchant?: StaffAuthPayload | null } = {}) {
  const merchantId = merchant?.userId || "merch_1";
  const [orders, setOrders] = useState<MerchantOrderItem[]>([]);
  const [chats, setChats] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"orders" | "create" | "chat">("orders");
  const [orderSearch, setOrderSearch] = useState("");
  const [readinessFilter, setReadinessFilter] = useState("ALL");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [parcelBrief, setParcelBrief] = useState("");
  const [parcelValue, setParcelValue] = useState("");
  const [pickupArea, setPickupArea] = useState("");
  const [pickupDetails, setPickupDetails] = useState("");
  const [deliveryArea, setDeliveryArea] = useState("");
  const [deliveryDetails, setDeliveryDetails] = useState("");
  const [readinessStatus, setReadinessStatus] = useState<
    "READY_FOR_PICKUP" | "NEEDS_PREPARATION"
  >("NEEDS_PREPARATION");
  const [serviceType, setServiceType] = useState<"STANDARD" | "EXPRESS">("STANDARD");
  const [paymentMethod, setPaymentMethod] = useState<"BANK_CARD" | "E_WALLET">("BANK_CARD");
  const [receiptFileName, setReceiptFileName] = useState("");
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState("");
  const [intakeStatus, setIntakeStatus] = useState<{ accepting: boolean; pauseMessageAr?: string }>({
    accepting: true,
  });
  const [extras, setExtras] = useState<ExtraParcel[]>([]);
  const storePhoneKey = `batka_store_phone_${merchantId}`;
  const [storePhone, setStorePhone] = useState(() => localStorage.getItem(storePhoneKey) ?? "");
  const [total, setTotal] = useState<number | null>(null);
  const { showDialog, showToast } = useNotify();
  const [chatInput, setChatInput] = useState("");
  const [chatPhoto, setChatPhoto] = useState("");

  async function loadOrders(silent = false) {
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`/api/b2b/orders?merchantId=${encodeURIComponent(merchantId)}`);
      const data = await res.json();
      if (data.ok) {
        setOrders(data.orders);
        if (Array.isArray(data.chats)) setChats(data.chats);
      }
    } catch {
      showDialog({
        kind: "error",
        title: "تعذر تحميل الطلبات",
        message: "حدث خطأ أثناء جلب قائمة طلبات المتجر، يرجى المحاولة مرة أخرى.",
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOrders();
    void (async () => {
      try {
        const res = await fetch("/api/b2c/payment-settings");
        const data = await res.json();
        if (data.ok && data.intake) {
          setIntakeStatus(data.intake);
        }
      } catch {
        // Fallback to accepting
      }
    })();
  }, []);

  const [zones, setZones] = useState<Array<{ name: string; governorate: string }>>([]);

  useEffect(() => {
    void (async () => {
      try {
        const data = await (await fetch("/api/zones")).json();
        if (data.ok) setZones(data.zones);
      } catch {
        // The selects stay on their defaults.
      }
    })();
  }, []);

  const requestIdRef = useRef<string | null>(null);
  const online = useOnline(() => {
    void loadOrders();
  });
  const outbox = useOutbox("b2b", (_item, data) => {
    const tracking = (data as { order?: { trackingNumber?: string } }).order?.trackingNumber ?? "";
    showToast(`وصل طلب المتجر للعمليات (رقم التتبع ${tracking})`, "success");
    void loadOrders();
  });

  useLiveRefresh(() => void loadOrders(true));
  useRealtimeNotifications("merchant", merchantId, (ev) => {
    showToast(`${ev.titleAr}: ${ev.bodyAr}`, "info");
  });

  const governorateOf = (area: string) => zones.find((z) => z.name === area)?.governorate ?? "GAZA";

  const addressOf = (area: string, details: string) => ({
    governorate: governorateOf(area),
    city: "غزة",
    area: area.trim(),
    neighborhood: area.trim(),
    details: details.trim(),
  });
  const person = (name: string, phone: string, area: string, details: string, brief: string, value = "") => ({
    customer: { name, phone },
    recipient: { name, phone, address: addressOf(area, details) },
    parcelBrief: brief,
    parcelValue: Number(value) > 0 ? Number(value) : 0,
  });
  const setExtra = (key: string, patch: Partial<ExtraParcel>) =>
    setExtras((list) => list.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  // The amount to transfer, once every area is chosen.
  const deliveryAreas = [deliveryArea, ...extras.map((x) => x.area)];
  const quoteKey = [pickupArea, serviceType, ...deliveryAreas].join("|");
  useEffect(() => {
    setTotal(null);
    if (!pickupArea || deliveryAreas.some((a) => !a)) return;
    let stale = false;
    void fetch("/api/b2b/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pickupAddress: addressOf(pickupArea, "-"),
        serviceType,
        deliveries: deliveryAreas.map((a) => addressOf(a, "-")),
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (!stale && data.ok) setTotal(data.total);
      })
      .catch(() => { });
    return () => {
      stale = true;
    };
  }, [quoteKey, zones]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const first = person(customerName, customerPhone, deliveryArea, deliveryDetails, parcelBrief, parcelValue);
    const shared = {
      pickupAddress: addressOf(pickupArea, pickupDetails),

      serviceType,
      readinessStatus,
      expectedReadyAt:
        readinessStatus === "NEEDS_PREPARATION"
          ? new Date(Date.now() + 3600_000).toISOString()
          : null,
      paymentMethod,
      receiptUrl: receiptPreviewUrl || null,
      pickupPhone: storePhone.trim(),
    };
    localStorage.setItem(storePhoneKey, storePhone.trim());
    const url = extras.length ? "/api/b2b/orders/batch" : "/api/b2b/orders";
    const body = extras.length
      ? { ...shared, parcels: [first, ...extras.map((x) => person(x.name, x.phone, x.area, x.details, x.brief, x.value))] }
      : { ...shared, ...first, merchantId };
    const summary = `${pickupArea} ← ${deliveryAreas.join("، ")} — ${extras.length ? `${extras.length + 1} طرود` : parcelBrief || "طرد"}`;
    const requestId = (requestIdRef.current ??= crypto.randomUUID());
    const result = await sendOrder({ url, body, requestId });
    if (result.state === "retry") {
      const stored = outbox.enqueue({
        requestId,
        kind: "b2b",
        url,
        body,
        summary,
        queuedAt: new Date().toISOString(),
      });
      if (!stored) {
        showDialog({ kind: "error", title: "تعذر حفظ الطلب", message: "لا يوجد اتصال، ومساحة التخزين على جهازك ممتلئة. حاول عند توفر الاتصال." });
        return;
      }
      requestIdRef.current = null;
      setReceiptFileName("");
      setReceiptPreviewUrl("");
      setExtras([]);
    setParcelValue("");
      setTab("orders");
      showDialog({
        kind: "warning",
        title: "تم حفظ الطلب على جهازك",
        message: "الاتصال ضعيف أو مقطوع، فسيُرسل الطلب تلقائياً عند عودة الاتصال. لم يصل للعمليات بعد، فلا تغلق التطبيق قبل ذلك.",
      });
      return;
    }
    const data = (result.state === "sent" ? result.data : { ok: false, messageAr: result.messageAr }) as unknown as {
      ok: boolean;
      messageAr?: string;
      order: { trackingNumber: string };
      orders?: Array<{ trackingNumber: string }>;
    };
    if (!data.ok) {
      showDialog({
        kind: "error",
        title: "تعذر إنشاء الطلب",
        message: data.messageAr ?? "حدث خطأ أثناء إنشاء طلب المتجر، يرجى التحقق من البيانات.",
      });
      return;
    }
    requestIdRef.current = null;
    setReceiptFileName("");
    setReceiptPreviewUrl("");
    setExtras([]);
    setParcelValue("");
    setTab("orders");
    await loadOrders();
    showDialog({
      kind: "success",
      title: "تم إنشاء طلب المتجر بنجاح",
      message: "تم تسجيل الطلب وإرساله للمتابعة والتوصيل.",
      referenceLabel: "رقم التتبع",
      referenceValue: (data.orders ?? [data.order]).map((o) => o.trackingNumber).join("، "),
      primaryActionLabel: "عرض قائمة الطلبات",
      onPrimaryAction: () => setTab("orders"),
    });
  }

  async function handleMarkReady(orderId: string) {
    const res = await fetch(`/api/b2b/orders/${orderId}/ready`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ merchantId }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast("تم تأكيد جاهزية الطرد وإشعار الإدارة للتعيين", "success");
      await loadOrders();
    }
  }

  async function handleSendChat(e: FormEvent) {
    e.preventDefault();
    if (!chatInput.trim() && !chatPhoto) return;
    const res = await fetch("/api/b2b/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: chatInput, ...(chatPhoto ? { attachment: chatPhoto } : {}) }),
    });
    const data = await res.json();
    if (data.ok) {
      setChatInput("");
      setChatPhoto("");
      await loadOrders();
    } else {
      showToast(data.messageAr ?? "تعذر إرسال الرسالة", "error");
    }
  }

  const readyCount = orders.filter((o) => o.readinessStatus === "READY_FOR_PICKUP").length;
  const prepCount = orders.filter((o) => o.readinessStatus === "NEEDS_PREPARATION").length;
  const filteredOrders = orders.filter((o) => {
    const matchesSearch =
      o.trackingNumber.toLowerCase().includes(orderSearch.trim().toLowerCase()) ||
      o.customer.name.includes(orderSearch.trim());
    const matchesReadiness =
      readinessFilter === "ALL" || o.readinessStatus === readinessFilter;
    return matchesSearch && matchesReadiness;
  });

  return (
    <DashboardShell
      portalTitle="لوحة المتجر"
      pageTitle="بوابة المتاجر والمنشآت (B2B)"
      pageSubtitle="إدارة طلبات الزبائن وحالة الجاهزية وفق اتفاقية المتجر"
      navItems={[
        { id: "orders", label: "طلباتي الحالية", icon: <Inventory2Icon fontSize="small" /> },
        { id: "create", label: "إنشاء طلب توصيل", icon: <AddCircleOutlineIcon fontSize="small" /> },
        { id: "chat", label: "محادثة الإدارة", icon: <ChatIcon fontSize="small" /> },
      ]}
      activeNavId={tab}
      onSelectNav={(id) => setTab(id as "orders" | "create" | "chat")}
      userTitle="متجر العائلة"
      userSubtitle="حساب تجاري موحد · اتفاقية فعّالة"
      logoutHref="/login/merchant"
      headerAction={
        <Button
          variant="contained"
          size="small"
          onClick={() => setTab("create")}
          sx={{ borderRadius: 999, px: 2.5, fontWeight: 700 }}
        >
          + طلب توصيل جديد
        </Button>
      }
    >
      <Box sx={{ mb: 2 }}>
        <InstallAppPrompt />
      </Box>
      {loading && <LinearProgress sx={{ mb: 3, borderRadius: 1 }} />}

      {/* Standardized KPI Strip */}
      {tab === "orders" && (
        <KpiGrid columns={{ xs: 1, sm: 3 }} sx={{ mb: 3 }}>
          <KpiStatCard
            title="إجمالي الطلبات الحالية"
            value={orders.length}
            icon={<ShippingIcon color="primary" />}
          />
          <KpiStatCard
            title="جاهز للاستلام"
            value={readyCount}
            valueColor="success.main"
            icon={<ReadyIcon color="success" />}
          />
          <KpiStatCard
            title="بانتظار التجهيز"
            value={prepCount}
            valueColor="warning.main"
            icon={<PendingIcon color="warning" />}
          />
        </KpiGrid>
      )}

      {tab === "create" && (
        <Card sx={{ maxWidth: 820, borderRadius: 2 }}>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="h6" fontWeight={700} gutterBottom>
              إنشاء طلب توصيل لزبون خارج المنصة
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              تُحتسب الرسوم تلقائياً حسب اتفاقية المتجر المعتمدة.
            </Typography>
            {!intakeStatus.accepting && (
              <Alert severity="warning" sx={{ mb: 2.5, borderRadius: 2 }}>
                {intakeStatus.pauseMessageAr || "تم إيقاف استقبال الطلبات الجديدة مؤقتاً."}
              </Alert>
            )}
            <Box component="form" onSubmit={handleCreate}>
              <Grid2 container spacing={2}>
                <Grid2 size={{ xs: 12, sm: 6 }}>
                  <TextField
                    fullWidth
                    label="اسم الزبون"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    required
                  />
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 6 }}>
                  <TextField
                    fullWidth
                    label="هاتف الزبون"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    required
                  />
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 6 }}>
                  <TextField
                    fullWidth
                    label="وصف الطرد"
                    value={parcelBrief}
                    onChange={(e) => setParcelBrief(e.target.value)}
                    required
                  />
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 6 }}>
                  <TextField
                    fullWidth
                    type="number"
                    label="قيمة الطرد (₪)"
                    helperText="سعر البضاعة. يحصّلها المندوب من المستلم إن كانت تسويتك بالطرد والتوصيل."
                    value={parcelValue}
                    onChange={(e) => setParcelValue(e.target.value)}
                    slotProps={{ htmlInput: { min: 0, step: "0.01" } }}
                  />
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 6 }}>
                  <TextField
                    select
                    fullWidth
                    label="منطقة الاستلام"
                    value={pickupArea}
                    onChange={(e) => setPickupArea(e.target.value)}
                    required
                  >
                    {[...new Set([pickupArea, ...zones.map((z) => z.name)])].filter(Boolean).map((name) => (
                      <MenuItem key={name} value={name}>
                        {name}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 6 }}>
                  <TextField
                    fullWidth
                    label="تفاصيل نقطة الاستلام"
                    value={pickupDetails}
                    onChange={(e) => setPickupDetails(e.target.value)}
                    required
                  />
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 6 }}>
                  <TextField
                    select
                    fullWidth
                    label="منطقة التسليم"
                    value={deliveryArea}
                    onChange={(e) => setDeliveryArea(e.target.value)}
                    required
                  >
                    {[...new Set([deliveryArea, ...zones.map((z) => z.name)])].filter(Boolean).map((name) => (
                      <MenuItem key={name} value={name}>
                        {name}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 6 }}>
                  <TextField
                    fullWidth
                    label="هاتف المتجر"
                    helperText="يتصل عليه المندوب عند الاستلام"
                    type="tel"
                    value={storePhone}
                    onChange={(e) => setStorePhone(e.target.value)}
                    required
                  />
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 6 }}>
                  <TextField
                    fullWidth
                    label="تفاصيل نقطة التسليم للزبون"
                    value={deliveryDetails}
                    onChange={(e) => setDeliveryDetails(e.target.value)}
                    required
                  />
                </Grid2>
                {extras.map((x, index) => (
                  <Grid2 key={x.key} size={{ xs: 12 }}>
                    <Box sx={{ border: "1px solid #E2E8F0", borderRadius: 2, p: 2 }}>
                      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1.5 }}>
                        <Typography fontWeight={800}>الطرد رقم {index + 2}</Typography>
                        <Button size="small" color="error" onClick={() => setExtras((l) => l.filter((o) => o.key !== x.key))}>
                          حذف
                        </Button>
                      </Box>
                      <Grid2 container spacing={2}>
                        <Grid2 size={{ xs: 12, sm: 6 }}>
                          <TextField fullWidth required label="اسم الزبون" value={x.name}
                            onChange={(e) => setExtra(x.key, { name: e.target.value })} />
                        </Grid2>
                        <Grid2 size={{ xs: 12, sm: 6 }}>
                          <TextField fullWidth required label="هاتف الزبون" value={x.phone}
                            onChange={(e) => setExtra(x.key, { phone: e.target.value })} />
                        </Grid2>
                        <Grid2 size={{ xs: 12, sm: 6 }}>
                          <TextField select fullWidth required label="منطقة التسليم" value={x.area}
                            onChange={(e) => setExtra(x.key, { area: e.target.value })}>
                            {zones.map((z) => (
                              <MenuItem key={z.name} value={z.name}>{z.name}</MenuItem>
                            ))}
                          </TextField>
                        </Grid2>
                        <Grid2 size={{ xs: 12, sm: 6 }}>
                          <TextField fullWidth required label="تفاصيل عنوان التسليم" value={x.details}
                            onChange={(e) => setExtra(x.key, { details: e.target.value })} />
                        </Grid2>
                        <Grid2 size={{ xs: 12, sm: 6 }}>
                          <TextField fullWidth required label="وصف الطرد" value={x.brief}
                            onChange={(e) => setExtra(x.key, { brief: e.target.value })} />
                        </Grid2>
                        <Grid2 size={{ xs: 12, sm: 6 }}>
                          <TextField fullWidth type="number" label="قيمة الطرد (₪)" value={x.value}
                            onChange={(e) => setExtra(x.key, { value: e.target.value })} />
                        </Grid2>
                      </Grid2>
                    </Box>
                  </Grid2>
                ))}
                <Grid2 size={{ xs: 12 }}>
                  <Button
                    fullWidth
                    variant="outlined"
                    disabled={extras.length >= 19}
                    onClick={() =>
                      setExtras((l) => [
                        ...l,
                        { key: crypto.randomUUID(), name: "", phone: "", area: "", details: "", brief: "", value: "" },
                      ])
                    }
                  >
                    + إضافة طرد لشخص آخر
                  </Button>
                </Grid2>
                {total !== null && (
                  <Grid2 size={{ xs: 12 }}>
                    <Alert severity="info" sx={{ borderRadius: 2 }}>
                      المبلغ المطلوب تحويله: <strong>{total} ₪</strong>
                      {extras.length > 0 && ` عن ${extras.length + 1} طرود — بتحويل واحد وإشعار واحد`}
                    </Alert>
                  </Grid2>
                )}
                <Grid2 size={{ xs: 12, sm: 6 }}>
                  <FormControl fullWidth>
                    <InputLabel>نوع التوصيل</InputLabel>
                    <Select
                      label="نوع التوصيل"
                      value={serviceType}
                      onChange={(e) => setServiceType(e.target.value as "STANDARD" | "EXPRESS")}
                    >
                      <MenuItem value="STANDARD">توصيل عادي (يمر بمركز الفرز حسب المنطقة)</MenuItem>
                      <MenuItem value="EXPRESS">توصيل سريع فوري (بدون فرز — تكلفة مختلفة)</MenuItem>
                    </Select>
                  </FormControl>
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 6 }}>
                  <FormControl fullWidth>
                    <InputLabel>حالة الجاهزية</InputLabel>
                    <Select
                      label="حالة الجاهزية"
                      value={readinessStatus}
                      onChange={(e) =>
                        setReadinessStatus(
                          e.target.value as "READY_FOR_PICKUP" | "NEEDS_PREPARATION",
                        )
                      }
                    >
                      <MenuItem value="READY_FOR_PICKUP">جاهز للاستلام الآن</MenuItem>
                      <MenuItem value="NEEDS_PREPARATION">يحتاج إلى تجهيز</MenuItem>
                    </Select>
                  </FormControl>
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 6 }}>
                  <FormControl fullWidth>
                    <InputLabel>طريقة الدفع</InputLabel>
                    <Select
                      label="طريقة الدفع"
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as "BANK_CARD" | "E_WALLET")}
                    >
                      <MenuItem value="BANK_CARD">تحويل بنكي / بطاقة</MenuItem>
                      <MenuItem value="E_WALLET">محفظة إلكترونية</MenuItem>
                    </Select>
                  </FormControl>
                </Grid2>
                <Grid2 size={{ xs: 12 }}>
                  <TransferDetails method={paymentMethod} />
                </Grid2>
                <Grid2 size={{ xs: 12, sm: 6 }}>
                  <Box
                    component="label"
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1.5,
                      p: 1.5,
                      borderRadius: 2,
                      border: "1px dashed #1241B0",
                      bgcolor: "#F8FAFC",
                      cursor: "pointer",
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
                              message: "يرجى اختيار صورة صالحة لإشعار التحويل.",
                            });
                          }
                        }
                      }}
                    />
                    <UploadIcon color="primary" />
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography variant="body2" fontWeight={700} color="primary" noWrap>
                        {receiptFileName ? `تم إرفاق: ${receiptFileName}` : "إرفاق صورة إشعار التحويل"}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        تظهر للعمليات والإدارة للتحقق من الدفع
                      </Typography>
                    </Box>
                    {receiptPreviewUrl && (
                      <Box
                        component="img"
                        src={receiptPreviewUrl}
                        alt="إشعار التحويل"
                        sx={{ width: 44, height: 44, objectFit: "cover", borderRadius: 1, border: "1px solid #E2E8F0" }}
                      />
                    )}
                  </Box>
                </Grid2>
              </Grid2>
              <Button type="submit" variant="contained" disabled={!intakeStatus.accepting} sx={{ mt: 3 }}>
                تأكيد الطلب والدفع الإلكتروني
              </Button>
            </Box>
          </CardContent>
        </Card>
      )}

      {(!online || outbox.items.length > 0) && (
        <Box sx={{ mb: 2 }}>
          <PendingOrders items={outbox.items} online={online} onRetry={() => void outbox.flush()} onDiscard={outbox.discard} />
        </Box>
      )}

      {tab === "orders" && (
        <Card sx={{ borderRadius: 2 }}>
          <CardContent sx={{ p: 3 }}>
            <Stack
              direction={{ xs: "column", sm: "row" }}
              justifyContent="space-between"
              alignItems={{ xs: "stretch", sm: "center" }}
              spacing={2}
              sx={{ mb: 2.5 }}
            >
              <Typography variant="h6" fontWeight={700}>
                الطلبات الحالية (الحالة الحالية فقط)
              </Typography>

              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                <TextField
                  size="small"
                  placeholder="بحث برقم التتبع أو الزبون..."
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  InputProps={{
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon fontSize="small" color="action" />
                      </InputAdornment>
                    ),
                  }}
                />
                <FormControl size="small" sx={{ minWidth: 160 }}>
                  <InputLabel>الجاهزية</InputLabel>
                  <Select
                    label="الجاهزية"
                    value={readinessFilter}
                    onChange={(e) => setReadinessFilter(e.target.value)}
                  >
                    <MenuItem value="ALL">الكل</MenuItem>
                    <MenuItem value="READY_FOR_PICKUP">جاهز للاستلام</MenuItem>
                    <MenuItem value="NEEDS_PREPARATION">يحتاج تجهيز</MenuItem>
                  </Select>
                </FormControl>
              </Stack>
            </Stack>

            <TableContainer>
              <Table sx={{ minWidth: 780 }}>
                <colgroup>
                  <col style={{ width: "13%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "18%" }} />
                  <col style={{ width: "15%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "10%" }} />
                  <col style={{ width: "12%" }} />
                </colgroup>
                <TableHead>
                  <TableRow>
                    <TableCell>رقم التتبع</TableCell>
                    <TableCell>الزبون</TableCell>
                    <TableCell>الحالة الحالية</TableCell>
                    <TableCell>الجاهزية</TableCell>
                    <TableCell>المندوب المعين</TableCell>
                    <TableCell>الرسوم</TableCell>
                    <TableCell align="left">إجراء</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filteredOrders.map((o) => (
                    <TableRow
                      key={o.orderId}
                      hover
                      sx={o.status === "DELIVERED" ? { bgcolor: "#ECFDF5", "&:hover": { bgcolor: "#D1FAE5" } } : undefined}
                    >
                      <TableCell sx={{ fontWeight: 700, whiteSpace: "nowrap" }}>
                        {o.trackingNumber}
                      </TableCell>
                      <TableCell>
                        {o.customer.name}
                        {(o.parcelValue ?? 0) > 0 && (
                          <Typography variant="caption" color="text.secondary" display="block">
                            قيمة الطرد: {o.parcelValue} ₪
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Chip
                          label={orderStatusLabel(o.status)}
                          size="small"
                          color={o.status === "DELIVERED" ? "success" : "primary"}
                          variant={o.status === "DELIVERED" ? "filled" : "outlined"}
                        />
                        {o.serviceType === "EXPRESS" && (
                          <Chip
                            label="توصيل سريع (بدون فرز)"
                            size="small"
                            color="secondary"
                            sx={{ mt: 0.5, display: "block", width: "fit-content" }}
                          />
                        )}
                        {o.returnStage && (
                          <Chip
                            label={
                              o.returnStage === "RETURNED"
                                ? "تم إرجاع الطرد للمتجر"
                                : o.returnStage === "IN_TRANSIT"
                                  ? "الطرد المرتجع في الطريق إليك"
                                  : "بدأ إرجاع الطرد"
                            }
                            size="small"
                            color={o.returnStage === "RETURNED" ? "success" : "warning"}
                            sx={{ mt: 0.5, display: "block", width: "fit-content" }}
                          />
                        )}
                        {o.sortingStage === "PICKUP_FOR_SORTING" && (
                          <Chip
                            label="مرحلة الفرز (جاري الاستلام من المتجر)"
                            size="small"
                            color="info"
                            sx={{ mt: 0.5, display: "block", width: "fit-content" }}
                          />
                        )}
                        {o.sortingStage === "IN_SORTING_CENTER" && (
                          <Chip
                            label="في مرحلة الفرز"
                            size="small"
                            color="warning"
                            sx={{ mt: 0.5, display: "block", width: "fit-content" }}
                          />
                        )}
                        {o.sortingStage === "SORTED_FOR_DELIVERY" && (
                          <Chip
                            label="تم الفرز والتوزيع"
                            size="small"
                            color="success"
                            sx={{ mt: 0.5, display: "block", width: "fit-content" }}
                          />
                        )}
                        {o.etaMinutes ? (
                          <Typography variant="caption" color="text.secondary" display="block">
                            {(() => {
                              const left = etaRemainingMs(o.etaMinutes, o.etaSetAt, Date.now());
                              return o.status === "DELIVERED" || o.status === "CANCELLED"
                                ? `وقت التوصيل: ${o.etaMinutes} دقيقة`
                                : `متبقي ${formatCountdown(left ?? 0)} من ${o.etaMinutes} دقيقة`;
                            })()}
                          </Typography>
                        ) : (
                          <Typography variant="caption" color="text.secondary" display="block">
                            الوقت بانتظار العمليات
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>{o.readinessStatus}</TableCell>
                      <TableCell>
                        {o.assignedCourier
                          ? `${o.assignedCourier.name} · ${o.assignedCourier.phone}`
                          : "—"}
                      </TableCell>
                      <TableCell>
                        <CurrencyText amount={o.feeAmount} />
                      </TableCell>
                      <TableActionsCell align="left">
                        {o.readinessStatus === "NEEDS_PREPARATION" ? (
                          <Button
                            variant="contained"
                            color="primary"
                            size="small"
                            onClick={() => void handleMarkReady(o.orderId)}
                            sx={{ borderRadius: 999, fontWeight: 700 }}
                          >
                            جاهز للاستلام
                          </Button>
                        ) : (
                          <Chip label="جاهز" size="small" color="success" />
                        )}
                      </TableActionsCell>
                    </TableRow>
                  ))}
                  {filteredOrders.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} align="center" sx={{ py: 4, color: "text.secondary" }}>
                        لا توجد طلبات مطابقة للبحث.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      )}

      {tab === "chat" && (
        <Card sx={{ maxWidth: 720, borderRadius: 2 }}>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="h6" fontWeight={700} gutterBottom>
              المحادثة المحفوظة مع إدارة بتكه
            </Typography>
            <Stack spacing={1.5} sx={{ mb: 2.5 }}>
              {chats.map((c) => (
                <Box
                  key={c.id}
                  sx={{ p: 2, borderRadius: 2, bgcolor: "#F8FAFC", border: "1px solid #E2E8F0" }}
                >
                  <Typography variant="caption" color="primary" fontWeight={700}>
                    {c.sender === "MERCHANT" ? "المتجر" : "الإدارة"}
                  </Typography>
                  <Typography variant="body2">{c.text}</Typography>
                  {c.hasAttachment && <AttachmentLink url={`/api/b2b/chat/${c.id}/attachment`} />}
                </Box>
              ))}
            </Stack>
            {/* The box has its own line so the two buttons are never squeezed. */}
            <Box component="form" onSubmit={handleSendChat} sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
              <TextField
                fullWidth
                multiline
                maxRows={4}
                size="small"
                placeholder="اكتب رسالة للإدارة..."
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
              />
              <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1.5 }}>
                <Button component="label" variant="outlined" color={chatPhoto ? "success" : "primary"} sx={{ flex: 1, py: 1 }}>
                  {chatPhoto ? "تم إرفاق فاتورة" : "إرفاق فاتورة"}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void readReceiptFileAsDataUrl(file).then(setChatPhoto).catch(() => showToast("يرجى اختيار صورة صالحة", "error"));
                    }}
                  />
                </Button>
                <Button type="submit" variant="contained" sx={{ flex: 1, py: 1 }}>
                  إرسال
                </Button>
              </Box>
            </Box>
          </CardContent>
        </Card>
      )}
    </DashboardShell>
  );
}
