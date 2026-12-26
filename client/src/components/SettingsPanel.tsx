import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  FormControlLabel,
  Grid2,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Paper,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Typography,
  useMediaQuery,
} from "@mui/material";
import {
  CreditCardOutlined as PaymentIcon,
  PriceChangeOutlined as PriceIcon,
  PlaceOutlined as ZoneIcon,
  ScheduleOutlined as ScheduleIcon,
  WarehouseOutlined as HubIcon,
} from "@mui/icons-material";
import { useNotify } from "./NotificationProvider.tsx";
import { BasePricingCard } from "./BasePricingCard.tsx";
import { readReceiptFileAsDataUrl } from "../utils/imageReceipt.ts";

export interface PaymentSettingsView {
  paymentBeneficiary?: string;
  bankName?: string;
  bankAccountNumber?: string;
  walletName?: string;
  walletNumber?: string;
  supportPhone?: string;
  paymentNoteAr?: string;
  paymentQr?: string | null;
  bankTransferEnabled?: boolean;
  eWalletEnabled?: boolean;
}

/** What the overview endpoint returns for the settings cards. */
export interface SettingsData {
  acceptingOrders?: boolean;
  currentlyAcceptingOrders?: boolean;
  pauseMessageAr?: string;
  blackoutEnabled?: boolean;
  blackoutStart?: string;
  blackoutEnd?: string;
  driverCommissionPct?: number;
  pricingRule?: { baseFee: number };
  paymentSettings?: PaymentSettingsView;
}

async function postJson(url: string, body: unknown): Promise<{ ok: boolean; messageAr?: string }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.ok !== false, messageAr: data.messageAr };
  } catch {
    return { ok: false, messageAr: "تعذر الاتصال بالخادم" };
  }
}

type SectionId = "intake" | "pricing" | "zones" | "hubs" | "payment";

/**
 * One place for the platform settings. Sections sit in a side list on wide screens and in
 * scrollable tabs on phones, so each task has its own short page instead of one long form.
 */
export function SettingsPanel({
  data,
  canEditIntake,
  canEditPricing,
  onSaved,
  zonesContent,
  hubsContent,
}: {
  data: SettingsData | null;
  canEditIntake: boolean;
  canEditPricing: boolean;
  onSaved: () => unknown;
  /** Service zones and route prices, owned by the hosting view. */
  zonesContent?: ReactNode;
  /** Sorting points with their address and contact, owned by the hosting view. */
  hubsContent?: ReactNode;
}) {
  const [section, setSection] = useState<SectionId>("intake");
  const wide = useMediaQuery("(min-width:900px)");
  if (!data) return null;

  const accepting = data.currentlyAcceptingOrders !== false;
  const sections: Array<{ id: SectionId; label: string; hint: string; icon: ReactElement; badge?: { text: string; color: "success" | "error" } }> = [
    {
      id: "intake",
      label: "أوقات الاستقبال",
      hint: "متى تستقبل الطلبات من المتاجر والزبائن",
      icon: <ScheduleIcon fontSize="small" />,
      badge: { text: accepting ? "مفتوح" : "متوقف", color: accepting ? "success" : "error" },
    },
    { id: "pricing", label: "التعرفة والعمولة", hint: "السعر الأساسي ونسبة السائق", icon: <PriceIcon fontSize="small" /> },
    ...(zonesContent
      ? [{ id: "zones" as const, label: "المناطق وأسعار المسارات", hint: "مناطق التغطية وتسعيرة كل حي ومسار", icon: <ZoneIcon fontSize="small" /> }]
      : []),
    ...(hubsContent
      ? [{ id: "hubs" as const, label: "نقاط الفرز", hint: "عنوان كل نقطة ورقم مسؤولها", icon: <HubIcon fontSize="small" /> }]
      : []),
    { id: "payment", label: "الدفع والدعم", hint: "حسابات التحويل ورقم الدعم", icon: <PaymentIcon fontSize="small" /> },
  ];
  const active = sections.find((x) => x.id === section) ?? sections[0];

  return (
    <Stack direction={wide ? "row" : "column"} spacing={3} alignItems="flex-start">
      <Paper variant="outlined" sx={{ borderRadius: 2, width: wide ? 280 : "100%", flexShrink: 0, overflow: "hidden" }}>
        {wide ? (
          <List disablePadding>
            {sections.map((x) => (
              <ListItemButton key={x.id} selected={x.id === active.id} onClick={() => setSection(x.id)} sx={{ py: 1.5, alignItems: "flex-start" }}>
                <ListItemIcon sx={{ minWidth: 36, mt: 0.5 }}>{x.icon}</ListItemIcon>
                <ListItemText
                  primary={
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Typography fontWeight={700}>{x.label}</Typography>
                      {x.badge && <Chip size="small" label={x.badge.text} color={x.badge.color} />}
                    </Stack>
                  }
                  secondary={x.hint}
                />
              </ListItemButton>
            ))}
          </List>
        ) : (
          <Tabs value={active.id} onChange={(_, v: SectionId) => setSection(v)} variant="scrollable" scrollButtons="auto">
            {sections.map((x) => (
              <Tab key={x.id} value={x.id} icon={x.icon} iconPosition="start" label={x.label} sx={{ minHeight: 48 }} />
            ))}
          </Tabs>
        )}
      </Paper>

      <Box sx={{ flex: 1, minWidth: 0, width: "100%" }}>
        {active.id === "intake" && <IntakeCard data={data} canEdit={canEditIntake} onSaved={onSaved} />}
        {active.id === "pricing" && (
          <BasePricingCard
            baseFee={data.pricingRule?.baseFee ?? null}
            commissionPct={typeof data.driverCommissionPct === "number" ? data.driverCommissionPct : null}
            canEdit={canEditPricing}
            onSaved={onSaved}
          />
        )}
        {active.id === "zones" && zonesContent}
        {active.id === "hubs" && hubsContent}
        {active.id === "payment" && (
          <PaymentCard settings={data.paymentSettings ?? {}} canEdit={canEditPricing} onSaved={onSaved} />
        )}
      </Box>
    </Stack>
  );
}

function IntakeCard({ data, canEdit, onSaved }: { data: SettingsData; canEdit: boolean; onSaved: () => unknown }) {
  const { showToast } = useNotify();
  const [enabled, setEnabled] = useState(false);
  const [start, setStart] = useState("22:00");
  const [end, setEnd] = useState("08:00");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const sourceKey = JSON.stringify([data.blackoutEnabled, data.blackoutStart, data.blackoutEnd, data.pauseMessageAr]);

  useEffect(() => {
    setEnabled(Boolean(data.blackoutEnabled));
    setStart(data.blackoutStart ?? "22:00");
    setEnd(data.blackoutEnd ?? "08:00");
    setMessage(data.pauseMessageAr ?? "");
    // Only a changed saved value should reset the form; a refresh with the same data keeps what is typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey]);

  async function save(acceptingOrders: boolean, done: string) {
    if (busy) return;
    setBusy(true);
    const r = await postJson("/api/admin/intake", {
      acceptingOrders,
      pauseMessageAr: message,
      blackoutEnabled: enabled,
      blackoutStart: start,
      blackoutEnd: end,
    });
    setBusy(false);
    if (!r.ok) {
      showToast(r.messageAr ?? "تعذر حفظ أوقات الاستقبال", "error");
      return;
    }
    showToast(done, "success");
    await onSaved();
  }

  const accepting = data.acceptingOrders !== false;
  return (
    <Card sx={{ borderRadius: 2 }}>
      <CardContent sx={{ p: 3 }}>
        <Typography variant="h6" fontWeight={700} gutterBottom>
          أوقات استقبال الطلبات
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          تسري على الطلبات من المتاجر والزبائن معًا. تقدر توقف الاستقبال يدويًا الآن، أو تحدد فترة إيقاف يومية.
        </Typography>
        {!canEdit && (
          <Alert severity="info" sx={{ mb: 2, borderRadius: 2 }}>
            ليس لديك صلاحية تعديل أوقات الاستقبال — وضع العرض فقط.
          </Alert>
        )}
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
          <Chip
            label={data.currentlyAcceptingOrders === false ? "لا يستقبل طلبات حاليًا" : "يستقبل الطلبات حاليًا"}
            color={data.currentlyAcceptingOrders === false ? "error" : "success"}
          />
          {data.blackoutEnabled && (
            <Chip label={`إيقاف يومي: ${data.blackoutStart} - ${data.blackoutEnd}`} color="warning" variant="outlined" />
          )}
          {!accepting && <Chip label="موقوف يدويًا" color="error" variant="outlined" />}
        </Stack>
        <Stack spacing={1.75} sx={{ maxWidth: 520 }}>
          <Button
            variant="outlined"
            disabled={!canEdit || busy}
            color={accepting ? "warning" : "success"}
            onClick={() =>
              void save(!accepting, accepting ? "تم إيقاف استقبال الطلبات يدويًا" : "تم تفعيل استقبال الطلبات")
            }
          >
            {accepting ? "إيقاف استقبال الطلبات يدويًا الآن" : "إعادة فتح استقبال الطلبات"}
          </Button>
          <FormControlLabel
            control={<Switch checked={enabled} disabled={!canEdit} onChange={(e) => setEnabled(e.target.checked)} />}
            label="تفعيل فترة إيقاف يومية (للمتاجر والزبائن)"
          />
          <Stack direction="row" spacing={1.5}>
            <TextField fullWidth size="small" type="time" label="من الساعة" value={start} disabled={!canEdit}
              onChange={(e) => setStart(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField fullWidth size="small" type="time" label="إلى الساعة" value={end} disabled={!canEdit}
              onChange={(e) => setEnd(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
          </Stack>
          <TextField fullWidth size="small" label="رسالة التوقف للزبائن والمتاجر" value={message} disabled={!canEdit}
            onChange={(e) => setMessage(e.target.value)} />
          {canEdit && (
            <Button variant="contained" disabled={busy} onClick={() => void save(accepting, "تم حفظ أوقات استقبال الطلبات")}>
              حفظ أوقات الاستقبال
            </Button>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}

function PaymentCard({ settings, canEdit, onSaved }: { settings: PaymentSettingsView; canEdit: boolean; onSaved: () => unknown }) {
  const { showToast } = useNotify();
  const [form, setForm] = useState({
    paymentBeneficiary: "",
    bankName: "",
    bankAccountNumber: "",
    walletName: "",
    walletNumber: "",
    supportPhone: "",
    paymentNoteAr: "",
    bankTransferEnabled: true,
    eWalletEnabled: true,
    paymentQr: "",
  });
  const [busy, setBusy] = useState(false);
  const sourceKey = JSON.stringify(settings);

  useEffect(() => {
    setForm({
      paymentBeneficiary: settings.paymentBeneficiary ?? "",
      bankName: settings.bankName ?? "",
      bankAccountNumber: settings.bankAccountNumber ?? "",
      walletName: settings.walletName ?? "",
      walletNumber: settings.walletNumber ?? "",
      supportPhone: settings.supportPhone ?? "",
      paymentNoteAr: settings.paymentNoteAr ?? "",
      bankTransferEnabled: settings.bankTransferEnabled !== false,
      eWalletEnabled: settings.eWalletEnabled !== false,
      paymentQr: settings.paymentQr ?? "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  async function save() {
    if (busy) return;
    setBusy(true);
    const r = await postJson("/api/admin/payment-settings", form);
    setBusy(false);
    if (!r.ok) {
      showToast(r.messageAr ?? "تعذر حفظ إعدادات الدفع", "error");
      return;
    }
    showToast("تم حفظ إعدادات الدفع وتحديثها للعملاء", "success");
    await onSaved();
  }

  return (
    <Card sx={{ borderRadius: 2 }}>
      <CardContent sx={{ p: 3 }}>
        <Typography variant="h6" fontWeight={700} gutterBottom>
          بيانات الدفع والدعم (تظهر للعميل)
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
          الحسابات البنكية والمحافظ وملاحظة الدفع ورقم الدعم. تظهر فورًا في شاشة الدفع للزبون والمتجر.
        </Typography>
        {!canEdit && (
          <Alert severity="info" sx={{ mb: 2, borderRadius: 2 }}>
            ليس لديك صلاحية تعديل بيانات الدفع — وضع العرض فقط.
          </Alert>
        )}
        <Grid2 container spacing={2} sx={{ mb: 2.5 }}>
          <Grid2 size={{ xs: 12 }}>
            <TextField fullWidth size="small" label="الجهة المستفيدة" value={form.paymentBeneficiary} disabled={!canEdit}
              onChange={(e) => set("paymentBeneficiary", e.target.value)} />
          </Grid2>
          <Grid2 size={{ xs: 12, md: 6 }}>
            <Stack spacing={1.5} sx={{ p: 2, border: "1px solid #E2E8F0", borderRadius: 2 }}>
              <FormControlLabel
                control={<Switch checked={form.bankTransferEnabled} disabled={!canEdit} onChange={(e) => set("bankTransferEnabled", e.target.checked)} />}
                label="تفعيل التحويل البنكي"
              />
              <TextField fullWidth size="small" label="اسم البنك / نوع الحساب" value={form.bankName} disabled={!canEdit}
                onChange={(e) => set("bankName", e.target.value)} />
              <TextField fullWidth size="small" label="رقم الحساب / IBAN" value={form.bankAccountNumber} disabled={!canEdit}
                onChange={(e) => set("bankAccountNumber", e.target.value)} />
            </Stack>
          </Grid2>
          <Grid2 size={{ xs: 12, md: 6 }}>
            <Stack spacing={1.5} sx={{ p: 2, border: "1px solid #E2E8F0", borderRadius: 2 }}>
              <FormControlLabel
                control={<Switch checked={form.eWalletEnabled} disabled={!canEdit} onChange={(e) => set("eWalletEnabled", e.target.checked)} />}
                label="تفعيل المحفظة الإلكترونية"
              />
              <TextField fullWidth size="small" label="اسم المحفظة الإلكترونية" value={form.walletName} disabled={!canEdit}
                onChange={(e) => set("walletName", e.target.value)} />
              <TextField fullWidth size="small" label="رقم المحفظة" value={form.walletNumber} disabled={!canEdit}
                onChange={(e) => set("walletNumber", e.target.value)} />
            </Stack>
          </Grid2>
          <Grid2 size={{ xs: 12, md: 6 }}>
            <TextField fullWidth size="small" label="رقم الدعم الفني لبتكه (يظهر للزبون والمندوب عند الإلغاء)" value={form.supportPhone}
              disabled={!canEdit} onChange={(e) => set("supportPhone", e.target.value)} slotProps={{ htmlInput: { dir: "ltr" } }} />
          </Grid2>
          <Grid2 size={{ xs: 12 }}>
            <TextField fullWidth size="small" label="ملاحظة ملخص الرسوم والدفع للعميل" value={form.paymentNoteAr}
              disabled={!canEdit} onChange={(e) => set("paymentNoteAr", e.target.value)} />
          </Grid2>
        </Grid2>
        <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" sx={{ mb: 2 }}>
          {form.paymentQr && (
            <Box component="img" src={form.paymentQr} alt="رمز QR للدفع"
              sx={{ width: 96, height: 96, objectFit: "contain", border: "1px solid #E2E8F0", borderRadius: 2 }} />
          )}
          {canEdit && (
            <Button component="label" variant="outlined">
              {form.paymentQr ? "تغيير صورة QR" : "رفع صورة QR للدفع"}
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  void readReceiptFileAsDataUrl(file)
                    .then((url) => set("paymentQr", url))
                    .catch(() => showToast("يرجى اختيار صورة صالحة", "error"));
                }}
              />
            </Button>
          )}
          {canEdit && form.paymentQr && (
            <Button color="error" onClick={() => set("paymentQr", "")}>
              إزالة
            </Button>
          )}
          <Typography variant="caption" color="text.secondary">
            تظهر للزبون عند الدفع بعد الضغط على «حفظ». بدونها لا يظهر أي رمز.
          </Typography>
        </Stack>
        {canEdit && (
          <Button variant="contained" disabled={busy} onClick={() => void save()}>
            حفظ بيانات الدفع
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
