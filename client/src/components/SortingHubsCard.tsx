import { useState } from "react";
import { Alert, Box, Button, Card, CardContent, FormControl, InputLabel, MenuItem, Select, Stack, TextField, Typography } from "@mui/material";
import { useNotify } from "./NotificationProvider.tsx";

export interface SortingHubItem {
  id: string;
  name: string;
  governorate: string;
  address?: string;
  contactName?: string;
  phone?: string;
  isActive: boolean;
}

const GOV_OPTIONS = [
  { value: "GAZA", label: "غزة" },
  { value: "NORTH_GAZA", label: "شمال غزة" },
  { value: "MIDDLE_AREA", label: "الوسطى" },
  { value: "KHAN_YUNIS", label: "خانيونس" },
  { value: "RAFAH", label: "رفح" },
] as const;

async function send(method: string, url: string, body?: unknown): Promise<{ ok: boolean; messageAr?: string; hub?: SortingHubItem }> {
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.ok !== false, messageAr: data.messageAr, hub: data.hub };
  } catch {
    return { ok: false, messageAr: "تعذر الاتصال بالخادم" };
  }
}

function HubRow({ hub, canEdit, onChanged }: { hub: SortingHubItem; canEdit: boolean; onChanged: () => unknown }) {
  const { showToast } = useNotify();
  const [governorate, setGovernorate] = useState(hub.governorate);
  const [address, setAddress] = useState(hub.address ?? "");
  const [phone, setPhone] = useState(hub.phone ?? "");
  const [contactName, setContactName] = useState(hub.contactName ?? "");
  const [busy, setBusy] = useState(false);
  const dirty =
    governorate !== hub.governorate ||
    address !== (hub.address ?? "") ||
    phone !== (hub.phone ?? "") ||
    contactName !== (hub.contactName ?? "");

  async function save() {
    setBusy(true);
    const r = await send("PATCH", `/api/admin/sorting-hubs/${encodeURIComponent(hub.id)}`, { governorate, address: address.trim(), phone: phone.trim(), contactName: contactName.trim() });
    setBusy(false);
    if (!r.ok) {
      showToast(r.messageAr ?? "تعذر حفظ نقطة الفرز", "error");
      return;
    }
    showToast(`تم حفظ نقطة الفرز: ${hub.name}`, "success");
    await onChanged();
  }

  async function remove() {
    setBusy(true);
    const r = await send("DELETE", `/api/admin/sorting-hubs/${encodeURIComponent(hub.id)}`);
    setBusy(false);
    if (!r.ok) {
      showToast(r.messageAr ?? "تعذر حذف نقطة الفرز", "error");
      return;
    }
    showToast(`تم حذف نقطة الفرز: ${hub.name}`, "info");
    await onChanged();
  }

  return (
    <Box sx={{ p: 1.5, borderRadius: 2, border: "1px solid #E2E8F0", bgcolor: "#F8FAFC" }}>
      <Typography fontWeight={800} sx={{ mb: 1 }}>{hub.name}</Typography>
      <Stack direction={{ xs: "column", md: "row" }} spacing={1}>
        <FormControl size="small" sx={{ minWidth: 130 }} disabled={!canEdit}>
          <InputLabel>المحافظة</InputLabel>
          <Select label="المحافظة" value={governorate} onChange={(e) => setGovernorate(e.target.value)}>
            {GOV_OPTIONS.map((g) => <MenuItem key={g.value} value={g.value}>{g.label}</MenuItem>)}
          </Select>
        </FormControl>
        <TextField size="small" label="العنوان (يراه المندوب)" value={address} onChange={(e) => setAddress(e.target.value)}
          disabled={!canEdit} slotProps={{ htmlInput: { maxLength: 300 } }} sx={{ flex: 2 }} />
        <TextField size="small" label="اسم المسؤول" value={contactName} onChange={(e) => setContactName(e.target.value)}
          disabled={!canEdit} slotProps={{ htmlInput: { maxLength: 120 } }} sx={{ flex: 1 }} />
        <TextField size="small" label="جوال المسؤول" value={phone} onChange={(e) => setPhone(e.target.value)}
          disabled={!canEdit} slotProps={{ htmlInput: { maxLength: 40, inputMode: "tel" } }} sx={{ flex: 1 }} />
      </Stack>
      {!address.trim() && <Typography variant="caption" color="warning.main" display="block" sx={{ mt: 0.5 }}>لا يوجد عنوان، لن يعرف المندوب أين يذهب.</Typography>}
      {canEdit && (
        <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
          <Button size="small" variant="contained" disabled={busy || !dirty} onClick={() => void save()}>حفظ</Button>
          <Button size="small" color="error" disabled={busy} onClick={() => void remove()}>حذف</Button>
        </Stack>
      )}
    </Box>
  );
}

/** Sorting points: Operations writes the address and contact once; couriers see them on every assignment. */
export function SortingHubsCard({ hubs, canEdit, onChanged }: { hubs: SortingHubItem[]; canEdit: boolean; onChanged: () => unknown }) {
  const { showToast } = useNotify();
  const [name, setName] = useState("");
  const [governorate, setGovernorate] = useState("GAZA");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [contactName, setContactName] = useState("");
  const [busy, setBusy] = useState(false);

  async function add() {
    setBusy(true);
    const r = await send("POST", "/api/admin/sorting-hubs", { name: name.trim(), governorate, address: address.trim(), phone: phone.trim(), contactName: contactName.trim() });
    setBusy(false);
    if (!r.ok) {
      showToast(r.messageAr ?? "تعذر إضافة نقطة الفرز", "error");
      return;
    }
    showToast(`تمت إضافة نقطة الفرز: ${name.trim()}`, "success");
    setName("");
    setAddress("");
    setPhone("");
    setContactName("");
    await onChanged();
  }

  return (
    <Card sx={{ borderRadius: 2 }}>
      <CardContent sx={{ p: 3 }}>
        <Typography variant="h6" fontWeight={700} gutterBottom>نقاط الفرز</Typography>
        <Alert severity="info" sx={{ mb: 2 }}>
          اكتب عنوان كل نقطة واسم مسؤولها وجواله مرة واحدة. يظهران تلقائياً للمندوب مع كل طلب، ولا تكتبهما عند الإسناد.
        </Alert>
        <Stack spacing={1.5}>
          {hubs.map((hub) => <HubRow key={`${hub.id}:${hub.governorate}:${hub.address}:${hub.contactName}:${hub.phone}`} hub={hub} canEdit={canEdit} onChanged={onChanged} />)}
        </Stack>
        {canEdit && (
          <Box sx={{ mt: 2.5 }}>
            <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1 }}>إضافة نقطة فرز</Typography>
            <Stack direction={{ xs: "column", md: "row" }} spacing={1} flexWrap="wrap" useFlexGap>
              <TextField size="small" label="الاسم" value={name} onChange={(e) => setName(e.target.value)} sx={{ minWidth: 160 }} />
              <FormControl size="small" sx={{ minWidth: 130 }}>
                <InputLabel>المحافظة</InputLabel>
                <Select label="المحافظة" value={governorate} onChange={(e) => setGovernorate(e.target.value)}>
                  {GOV_OPTIONS.map((g) => <MenuItem key={g.value} value={g.value}>{g.label}</MenuItem>)}
                </Select>
              </FormControl>
              <TextField size="small" label="العنوان" value={address} onChange={(e) => setAddress(e.target.value)} slotProps={{ htmlInput: { maxLength: 300 } }} sx={{ flex: 1, minWidth: 200 }} />
              <TextField size="small" label="اسم المسؤول" value={contactName} onChange={(e) => setContactName(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} sx={{ minWidth: 150 }} />
              <TextField size="small" label="جوال المسؤول" value={phone} onChange={(e) => setPhone(e.target.value)} slotProps={{ htmlInput: { maxLength: 40, inputMode: "tel" } }} sx={{ minWidth: 150 }} />
              <Button variant="contained" disabled={busy || !name.trim()} onClick={() => void add()}>إضافة</Button>
            </Stack>
          </Box>
        )}
      </CardContent>
    </Card>
  );
}
