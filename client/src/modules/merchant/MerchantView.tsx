import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  FormControl,
  FormHelperText,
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
  Inventory2Outlined as Inventory2Icon,
  LocalShippingOutlined as ShippingIcon,
  Schedule as PendingIcon,
  Search as SearchIcon,
  SettingsOutlined as SettingsIcon,
} from "@mui/icons-material";
import { DashboardShell } from "../../components/DashboardShell.tsx";
import { KpiGrid, KpiStatCard } from "../../components/KpiStatCard.tsx";
import { CurrencyText } from "../../components/TablePrimitives.tsx";
import { useNotify } from "../../components/NotificationProvider.tsx";
import { readReceiptFileAsDataUrl } from "../../utils/imageReceipt.ts";
import type { StaffAuthPayload } from "../auth/LoginView.tsx";
import { InstallAppPrompt } from "../../components/InstallAppPrompt.tsx";
import { merchantStageInfo } from "../../utils/merchant-stages.ts";
import { MerchantOrderStatus } from "./MerchantOrderStatus.tsx";
import { StoreSettings } from "./StoreSettings.tsx";
import { RefundAccountCard } from "../customer/RefundAccountCard.tsx";
import { PaymentNoticeDialog, type PaymentNoticeTarget } from "./PaymentNoticeDialog.tsx";
import { CancelRequestDialog, type CancelRequestTarget } from "./CancelRequestDialog.tsx";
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
  opsStatus?: "PENDING" | "APPROVED" | "REJECTED";
  opsNote?: string | null;
  courierAccept?: string;
  cancelRequest?: string | null;
  failureReason?: string | null;
  /** What Operations ask the store to pay for a returned parcel it had not paid for. */
  returnCharge?: number | null;
  etaMinutes?: number | null;
  etaSetAt?: string | null;
  readinessStatus: "READY_FOR_PICKUP" | "NEEDS_PREPARATION";
  feeAmount: number;
  parcelValue?: number;
  returnStage?: string | null;
  returnNote?: string | null;
  feePayer: string;
  assignedCourier: { name: string; phone: string } | null;
  receipt?: { status?: "PENDING_REVIEW" | "CONFIRMED" | "REJECTED" } | null;
}

interface ChatMessage {
  id: string;
  sender: "MERCHANT" | "ADMIN";
  text: string;
  at: string;
  hasAttachment?: boolean;
}

export function MerchantView({ merchant }: { merchant?: StaffAuthPayload | null } = {}) {
  const merchantId = merchant?.userId || "merch_1";
  const [orders, setOrders] = useState<MerchantOrderItem[]>([]);
  const [chats, setChats] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"orders" | "create" | "chat" | "settings">("orders");
  const [orderSearch, setOrderSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<"ALL" | "waiting" | "progress" | "done" | "stopped">("ALL");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [parcelBrief, setParcelBrief] = useState("");
  const [parcelValue, setParcelValue] = useState("");
  const [pickupArea, setPickupArea] = useState("");
  const [pickupDetails, setPickupDetails] = useState("");
  const [deliveryArea, setDeliveryArea] = useState("");
  const [deliveryDetails, setDeliveryDetails] = useState("");
  const [serviceType, setServiceType] = useState<"STANDARD" | "EXPRESS">("STANDARD");
  const [intakeStatus, setIntakeStatus] = useState<{ accepting: boolean; pauseMessageAr?: string }>({
    accepting: true,
  });
  const storePhoneKey = `batka_store_phone_${merchantId}`;
  const [storePhone, setStorePhone] = useState(() => localStorage.getItem(storePhoneKey) ?? "");
  const { showDialog, showToast } = useNotify();
  const [chatInput, setChatInput] = useState("");
  const [chatPhoto, setChatPhoto] = useState("");
  const [noticeFor, setNoticeFor] = useState<PaymentNoticeTarget | null>(null);
  const [cancelFor, setCancelFor] = useState<CancelRequestTarget | null>(null);
  const [supportPhone, setSupportPhone] = useState("");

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

  // The phone and address saved in the store settings are the defaults of every new order.
  function applyProfile(p: { phone?: string; addressArea?: string; addressDetails?: string }) {
    if (p.phone) setStorePhone(p.phone);
    if (p.addressArea) setPickupArea(p.addressArea);
    if (p.addressDetails) setPickupDetails(p.addressDetails);
  }

  useEffect(() => {
    void loadOrders();
    void (async () => {
      try {
        const data = await (await fetch("/api/b2b/profile")).json();
        if (data.ok && data.profile) applyProfile(data.profile);
      } catch {
        // Keep the last phone used on this device.
      }
    })();
    void (async () => {
      try {
        const res = await fetch("/api/b2c/payment-settings");
        const data = await res.json();
        if (data.ok && data.intake) {
          setIntakeStatus(data.intake);
        }
        if (typeof data.paymentSettings?.supportPhone === "string") setSupportPhone(data.paymentSettings.supportPhone);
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
  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const first = person(customerName, customerPhone, deliveryArea, deliveryDetails, parcelBrief, parcelValue);
    const shared = {
      pickupAddress: addressOf(pickupArea, pickupDetails),

      serviceType,
      readinessStatus: "READY_FOR_PICKUP" as const,
      expectedReadyAt: null,
      pickupPhone: storePhone.trim(),
    };
    localStorage.setItem(storePhoneKey, storePhone.trim());
    const url = "/api/b2b/orders";
    const body = { ...shared, ...first, merchantId };
    const summary = `${pickupArea} ← ${deliveryArea} — ${parcelBrief || "طرد"}`;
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

  const expressCount = orders.filter((o) => o.serviceType === "EXPRESS").length;
  const standardCount = orders.length - expressCount;
  const filteredOrders = orders.filter((o) => {
    const matchesSearch =
      o.trackingNumber.toLowerCase().includes(orderSearch.trim().toLowerCase()) ||
      o.customer.name.includes(orderSearch.trim());
    return matchesSearch && (stageFilter === "ALL" || merchantStageInfo(o).tone === stageFilter);
  });

  return (
    <DashboardShell
      portalTitle="لوحة المتجر"
      pageTitle="بوابة المتاجر والمنشآت"
      pageSubtitle="إدارة طلبات الزبائن وفق اتفاقية المتجر"
      navItems={[
        { id: "orders", label: "طلباتي الحالية", icon: <Inventory2Icon fontSize="small" /> },
        { id: "create", label: "إنشاء طلب توصيل", icon: <AddCircleOutlineIcon fontSize="small" /> },
        { id: "chat", label: "محادثة الإدارة", icon: <ChatIcon fontSize="small" /> },
        { id: "settings", label: "إعدادات المتجر", icon: <SettingsIcon fontSize="small" /> },
      ]}
      activeNavId={tab}
      onSelectNav={(id) => setTab(id as "orders" | "create" | "chat" | "settings")}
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
            title="توصيل سريع فوري"
            value={expressCount}
            valueColor="success.main"
            icon={<ReadyIcon color="success" />}
          />
          <KpiStatCard
            title="توصيل عادي (عبر الفرز)"
            value={standardCount}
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
                    <FormHelperText>
                      {serviceType === "EXPRESS"
                        ? "يُسند مباشرة لمندوب توصيل يستلمه من المتجر ويوصله للزبون دون المرور بالفرز."
                        : "يستلمه المندوب من المتجر إلى مركز الفرز، ثم يُوجَّه مندوب توصيل حسب منطقة الزبون."}
                    </FormHelperText>
                  </FormControl>
                </Grid2>
                <Grid2 size={{ xs: 12 }}>
                  <Alert severity="info" sx={{ borderRadius: 2 }}>
                    سعر التوصيل تحدده العمليات لكل طلب ويُحاسَب على المتجر لاحقًا، ولا يُطلب منك تحويل أو إيصال الآن.
                    الزبون يحاسب المتجر مباشرة، وقيمة الطرد للعلم فقط ولا تُحصَّل منه عبر المنصة.
                  </Alert>
                </Grid2>
              </Grid2>
              <Button type="submit" variant="contained" disabled={!intakeStatus.accepting} sx={{ mt: 3 }}>
                إرسال الطلب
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
                الطلبات الحالية
              </Typography>

              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                <TextField
                  select
                  size="small"
                  label="تصفية"
                  value={stageFilter}
                  onChange={(e) => setStageFilter(e.target.value as typeof stageFilter)}
                  sx={{ minWidth: 160 }}
                >
                  <MenuItem value="ALL">الكل</MenuItem>
                  <MenuItem value="waiting">بانتظار</MenuItem>
                  <MenuItem value="progress">قيد التنفيذ</MenuItem>
                  <MenuItem value="done">تم التسليم</MenuItem>
                  <MenuItem value="stopped">ملغي / مرفوض</MenuItem>
                </TextField>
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
              </Stack>
            </Stack>

            <TableContainer sx={{ display: { xs: "none", md: "block" } }}>
              <Table sx={{ minWidth: 780 }}>
                <colgroup>
                  <col style={{ width: "11%" }} />
                  <col style={{ width: "14%" }} />
                  <col style={{ width: "30%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "10%" }} />
                  <col style={{ width: "19%" }} />
                </colgroup>
                <TableHead>
                  <TableRow>
                    <TableCell>رقم التتبع</TableCell>
                    <TableCell>الزبون</TableCell>
                    <TableCell>الحالة الحالية</TableCell>
                    <TableCell>المندوب المعين</TableCell>
                    <TableCell>الرسوم</TableCell>
                    <TableCell>إشعار الدفع</TableCell>
                    <TableCell sx={{ minWidth: 150 }}>إلغاء</TableCell>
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
                        <MerchantOrderStatus order={o} />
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
                      </TableCell>
                      <TableCell>
                        {o.assignedCourier
                          ? `${o.assignedCourier.name} · ${o.assignedCourier.phone}`
                          : "—"}
                      </TableCell>
                      <TableCell>
                        {o.feeAmount > 0 ? <CurrencyText amount={o.feeAmount} /> : <Typography variant="caption" color="text.secondary">تحدده العمليات</Typography>}
                      </TableCell>
                      <TableCell>
                        <PaymentNoticeCell order={o} onUpload={() => setNoticeFor({ orderId: o.orderId, trackingNumber: o.trackingNumber, feeAmount: o.status === "CANCELLED" && (o.returnCharge ?? 0) > 0 ? Number(o.returnCharge) : o.feeAmount })} />
                      </TableCell>
                      <TableCell>
                        <CancelCell order={o} supportPhone={supportPhone} onCancel={() => setCancelFor({ orderId: o.orderId, trackingNumber: o.trackingNumber })} />
                      </TableCell>
                    </TableRow>
                  ))}
                  {filteredOrders.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} align="center" sx={{ py: 4, color: "text.secondary" }}>
                        لا توجد طلبات مطابقة.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>

            {/* Phones and narrow screens: one card per order instead of a wide table. */}
            <Stack spacing={1.5} sx={{ display: { xs: "flex", md: "none" } }}>
              {filteredOrders.map((o) => (
                <Box
                  key={o.orderId}
                  sx={{
                    border: "1px solid",
                    borderColor: "divider",
                    borderRadius: 2,
                    p: 1.5,
                    bgcolor: o.status === "DELIVERED" ? "#ECFDF5" : "background.paper",
                  }}
                >
                  <Stack direction="row" justifyContent="space-between" alignItems="baseline" spacing={1} sx={{ mb: 1 }}>
                    <Typography fontWeight={800} sx={{ wordBreak: "break-all" }}>{o.trackingNumber}</Typography>
                    {o.feeAmount > 0 ? (
                      <CurrencyText amount={o.feeAmount} />
                    ) : (
                      <Typography variant="caption" color="text.secondary">الرسوم: تحدده العمليات</Typography>
                    )}
                  </Stack>
                  <Box sx={{ mb: 1, "& > div": { minWidth: 0 } }}>
                    <MerchantOrderStatus order={o} />
                  </Box>
                  <Typography variant="body2">الزبون: {o.customer.name}</Typography>
                  {(o.parcelValue ?? 0) > 0 && (
                    <Typography variant="caption" color="text.secondary" display="block">قيمة الطرد: {o.parcelValue} ₪</Typography>
                  )}
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                    المندوب: {o.assignedCourier ? `${o.assignedCourier.name} · ${o.assignedCourier.phone}` : "—"}
                  </Typography>
                  <Stack spacing={1}>
                    <PaymentNoticeCell order={o} onUpload={() => setNoticeFor({ orderId: o.orderId, trackingNumber: o.trackingNumber, feeAmount: o.status === "CANCELLED" && (o.returnCharge ?? 0) > 0 ? Number(o.returnCharge) : o.feeAmount })} />
                    <CancelCell order={o} supportPhone={supportPhone} onCancel={() => setCancelFor({ orderId: o.orderId, trackingNumber: o.trackingNumber })} />
                  </Stack>
                </Box>
              ))}
              {filteredOrders.length === 0 && (
                <Typography align="center" color="text.secondary" sx={{ py: 3 }}>لا توجد طلبات مطابقة.</Typography>
              )}
            </Stack>
          </CardContent>
        </Card>
      )}

      {tab === "settings" && <StoreSettings onSaved={applyProfile} />}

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
      <CancelRequestDialog order={cancelFor} supportPhone={supportPhone} onClose={() => setCancelFor(null)} onDone={() => void loadOrders(true)} />
      <PaymentNoticeDialog order={noticeFor} onClose={() => setNoticeFor(null)} onDone={() => void loadOrders(true)} />
    </DashboardShell>
  );
}

/** The store may ask for a cancel until a courier accepts; afterwards it phones Operations. */
function CancelCell({ order, supportPhone, onCancel }: { order: MerchantOrderItem; supportPhone: string; onCancel: () => void }) {
  if (["CANCELLED", "DELIVERED", "DELIVERY_FAILED", "RETURNED_TO_SENDER"].includes(order.status)) {
    return <Typography variant="caption" color="text.secondary">—</Typography>;
  }
  if (order.cancelRequest === "PENDING") return <Chip label="بانتظار قرار العمليات" size="small" color="warning" />;
  if (order.cancelRequest === "REJECTED") return <Chip label="رفضت العمليات الإلغاء" size="small" color="error" />;
  const open = ["CREATED", "AWAITING_COURIER_ASSIGNMENT", "COURIER_ASSIGNED"].includes(order.status);
  if (open && order.courierAccept !== "ACCEPTED" && order.opsStatus !== "REJECTED") {
    return (
      <Button size="small" color="error" variant="outlined" onClick={onCancel} sx={{ whiteSpace: "nowrap" }}>
        إلغاء الطلب
      </Button>
    );
  }
  return (
    <Stack spacing={0.25} sx={{ minWidth: 140 }}>
      <Typography variant="caption" color="text.secondary">للإلغاء اتصل بالعمليات</Typography>
      {supportPhone && (
        <Typography variant="caption" fontWeight={700} dir="ltr" sx={{ textAlign: "start" }}>
          <a href={`tel:${supportPhone}`}>{supportPhone}</a>
        </Typography>
      )}
    </Stack>
  );
}

/** Per-order payment state with the upload action beside it. */
function PaymentNoticeCell({ order, onUpload }: { order: MerchantOrderItem; onUpload: () => void }) {
  const status = order.receipt?.status;
  // A returned parcel the store had not paid for: Operations ask for an amount, paid with a transfer notice.
  if (order.status === "CANCELLED" && (order.returnCharge ?? 0) > 0) {
    return (
      <Stack spacing={0.5} alignItems="flex-start" sx={{ minWidth: 200 }}>
        <Typography variant="caption" fontWeight={800}>مطلوب منك {order.returnCharge} ₪ عن المرتجع</Typography>
        {status === "CONFIRMED" ? (
          <Chip label="تم تأكيد الدفع" size="small" color="success" />
        ) : (
          <>
            {status === "PENDING_REVIEW" && <Chip label="قيد المراجعة" size="small" color="warning" />}
            {status === "REJECTED" && <Chip label="الإشعار مرفوض" size="small" color="error" />}
            <Button size="small" variant={status === "PENDING_REVIEW" ? "text" : "contained"} onClick={onUpload} sx={{ whiteSpace: "nowrap" }}>
              {status ? "رفع إشعار جديد" : "رفع إشعار التحويل"}
            </Button>
          </>
        )}
      </Stack>
    );
  }
  // A cancelled or returned order that was paid shows what comes back and where to send it.
  if (order.status === "CANCELLED") {
    return (
      <Box sx={{ minWidth: 220 }}>
        <RefundAccountCard orderId={order.orderId} apiBase="/api/b2b" />
        <Typography variant="caption" color="text.secondary">—</Typography>
      </Box>
    );
  }
  if (!(order.feeAmount > 0)) {
    return <Typography variant="caption" color="text.secondary">بانتظار تحديد السعر</Typography>;
  }
  if (status === "CONFIRMED") return <Chip label="تم تأكيد الدفع" size="small" color="success" />;
  return (
    <Stack spacing={0.5} alignItems="flex-start">
      {status === "PENDING_REVIEW" && <Chip label="قيد المراجعة" size="small" color="warning" />}
      {status === "REJECTED" && <Chip label="الإشعار مرفوض" size="small" color="error" />}
      <Button size="small" variant={status ? "text" : "outlined"} onClick={onUpload} sx={{ whiteSpace: "nowrap" }}>
        {status ? "رفع إشعار جديد" : "رفع إشعار الدفع"}
      </Button>
    </Stack>
  );
}
