import { useEffect, useState } from "react";
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography,
} from "@mui/material";

interface Zone {
  name: string;
  governorate: string;
}

interface Party {
  name: string;
  phone: string;
  area: string;
  details: string;
}

const EMPTY: Party = { name: "", phone: "", area: "", details: "" };

/** Staff enter one parcel for a customer who is not on the platform. */
export function ManualOrderDialog({ open, onClose, onCreated }: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void | Promise<void>;
}) {
  const [zones, setZones] = useState<Zone[]>([]);
  const [sender, setSender] = useState<Party>(EMPTY);
  const [recipient, setRecipient] = useState<Party>(EMPTY);
  const [parcelBrief, setParcelBrief] = useState("");
  const [serviceType, setServiceType] = useState<"STANDARD" | "EXPRESS">("STANDARD");
  const [fee, setFee] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");

  useEffect(() => {
    if (!open) return;
    void fetch("/api/zones")
      .then((res) => res.json())
      .then((data) => data.ok && setZones(data.zones))
      .catch(() => {});
  }, [open]);

  const address = (p: Party) => {
    const zone = zones.find((z) => z.name === p.area);
    return {
      governorate: zone?.governorate ?? "GAZA",
      city: "غزة",
      area: p.area,
      neighborhood: p.area,
      details: p.details.trim() || "-",
    };
  };

  const ready =
    sender.name.trim() && sender.phone.trim() && sender.area && recipient.name.trim() &&
    recipient.phone.trim() && recipient.area && parcelBrief.trim();

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/orders/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sender: { name: sender.name.trim(), phone: sender.phone.trim(), address: address(sender) },
          recipient: { name: recipient.name.trim(), phone: recipient.phone.trim(), address: address(recipient) },
          parcelBrief: parcelBrief.trim(),
          serviceType,
          ...(fee.trim() !== "" && Number.isFinite(Number(fee)) ? { feeAmount: Number(fee) } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(data.messageAr ?? "تعذر إنشاء الطلب");
        return;
      }
      setDone(data.messageAr);
      setSender(EMPTY);
      setRecipient(EMPTY);
      setParcelBrief("");
      setFee("");
      setNote("");
      await onCreated();
    } catch {
      setError("تعذر الاتصال بالخادم");
    } finally {
      setBusy(false);
    }
  }

  const partyFields = (title: string, value: Party, set: (p: Party) => void) => (
    <Box sx={{ border: "1px solid #E2E8F0", borderRadius: 2, p: 1.75 }}>
      <Typography fontWeight={800} sx={{ mb: 1.25 }}>{title}</Typography>
      <Stack spacing={1.25}>
        <TextField size="small" required label="الاسم" value={value.name} onChange={(e) => set({ ...value, name: e.target.value })} />
        <TextField size="small" required label="الهاتف" value={value.phone} onChange={(e) => set({ ...value, phone: e.target.value })} />
        <TextField select size="small" required label="المنطقة" value={value.area} onChange={(e) => set({ ...value, area: e.target.value })}>
          {zones.map((z) => <MenuItem key={z.name} value={z.name}>{z.name}</MenuItem>)}
        </TextField>
        <TextField size="small" label="تفاصيل العنوان" value={value.details} onChange={(e) => set({ ...value, details: e.target.value })} />
      </Stack>
    </Box>
  );

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle fontWeight={800}>طلب توصيل لزبون خارج المنصة (طرد واحد)</DialogTitle>
      <DialogContent>
        <Stack spacing={1.75} sx={{ mt: 0.5 }}>
          {done && <Alert severity="success">{done}</Alert>}
          {error && <Alert severity="error">{error}</Alert>}
          {partyFields("المُرسِل (جهة الاستلام)", sender, setSender)}
          {partyFields("المستلم (جهة التسليم)", recipient, setRecipient)}
          <TextField size="small" required label="وصف الطرد" value={parcelBrief} onChange={(e) => setParcelBrief(e.target.value)} />
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.25}>
            <TextField select size="small" fullWidth label="نوع التوصيل" value={serviceType}
              onChange={(e) => setServiceType(e.target.value as "STANDARD" | "EXPRESS")}>
              <MenuItem value="STANDARD">عادي</MenuItem>
              <MenuItem value="EXPRESS">سريع</MenuItem>
            </TextField>
            <TextField size="small" fullWidth type="number" label="الرسوم (₪) — اتركه فارغاً للحساب التلقائي"
              value={fee} onChange={(e) => setFee(e.target.value)} />
          </Stack>
          <TextField size="small" label="ملاحظة داخلية (اختياري)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Typography variant="caption" color="text.secondary">
            يُعتمد الطلب مباشرة بدون موافقة ولا جاهزية، ويظهر في مرحلة "تعيين مندوب".
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>إغلاق</Button>
        <Button variant="contained" disabled={busy || !ready} onClick={() => void submit()}>
          إنشاء الطلب
        </Button>
      </DialogActions>
    </Dialog>
  );
}
