import { useEffect, useState } from "react";
import { Alert, Button, Card, CardContent, MenuItem, Stack, TextField, Typography } from "@mui/material";

interface StoreProfile {
  phone: string;
  bankName: string;
  bankAccountNumber: string;
  walletNumber: string;
  addressArea: string;
  addressDetails: string;
}

const EMPTY: StoreProfile = { phone: "", bankName: "", bankAccountNumber: "", walletNumber: "", addressArea: "", addressDetails: "" };

/** The store's own settings: its phone and the bank and wallet numbers Operations pay it on. */
export function StoreSettings({ onSaved }: { onSaved?: (profile: StoreProfile) => void } = {}) {
  const [form, setForm] = useState<StoreProfile>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [zones, setZones] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const res = await fetch("/api/b2b/profile");
        const data = await res.json();
        if (live && data.ok) setForm({ ...EMPTY, ...data.profile });
      } catch {
        // Offline: the form stays empty until the next visit.
      } finally {
        if (live) setLoaded(true);
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const data = await (await fetch("/api/zones")).json();
        if (data.ok) setZones((data.zones as Array<{ name: string }>).map((z) => z.name));
      } catch {
        // The area list stays empty offline.
      }
    })();
  }, []);

  const set = (key: keyof StoreProfile) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/b2b/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      setMessage({ ok: Boolean(data.ok), text: data.messageAr ?? (data.ok ? "تم الحفظ" : "تعذر الحفظ") });
      if (data.ok) {
        setForm({ ...EMPTY, ...data.profile });
        onSaved?.({ ...EMPTY, ...data.profile });
      }
    } catch {
      setMessage({ ok: false, text: "تعذر الاتصال بالخادم" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card sx={{ maxWidth: 720, borderRadius: 2 }}>
      <CardContent sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Typography variant="h6" fontWeight={800}>إعدادات المتجر</Typography>
          <Typography variant="body2" color="text.secondary">
            هذه البيانات تظهر لإدارة المنصة عند التواصل معك وعند تحويل مستحقاتك أو المبالغ المسترجعة.
          </Typography>
          <TextField label="رقم جوال المتجر" value={form.phone} disabled={!loaded}
            onChange={(e) => set("phone")(e.target.value)} slotProps={{ htmlInput: { maxLength: 20, dir: "ltr" } }} />
          <TextField select label="منطقة المتجر" value={form.addressArea} disabled={!loaded}
            onChange={(e) => set("addressArea")(e.target.value)}>
            {[...new Set([form.addressArea, ...zones])].filter(Boolean).map((name) => (
              <MenuItem key={name} value={name}>{name}</MenuItem>
            ))}
          </TextField>
          <TextField label="تفاصيل عنوان المتجر" value={form.addressDetails} disabled={!loaded}
            onChange={(e) => set("addressDetails")(e.target.value)} slotProps={{ htmlInput: { maxLength: 300 } }} />
          <TextField label="اسم البنك" value={form.bankName} disabled={!loaded}
            onChange={(e) => set("bankName")(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} />
          <TextField label="رقم الحساب البنكي" value={form.bankAccountNumber} disabled={!loaded}
            onChange={(e) => set("bankAccountNumber")(e.target.value)} slotProps={{ htmlInput: { maxLength: 80, dir: "ltr" } }} />
          <TextField label="رقم المحفظة" value={form.walletNumber} disabled={!loaded}
            onChange={(e) => set("walletNumber")(e.target.value)} slotProps={{ htmlInput: { maxLength: 40, dir: "ltr" } }} />
          {message && <Alert severity={message.ok ? "success" : "error"} sx={{ borderRadius: 2 }}>{message.text}</Alert>}
          <Button variant="contained" disabled={!loaded || saving} onClick={() => void save()} sx={{ alignSelf: "flex-start" }}>
            حفظ الإعدادات
          </Button>
        </Stack>
      </CardContent>
    </Card>
  );
}
