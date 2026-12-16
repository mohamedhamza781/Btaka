import { useEffect, useState } from "react";
import {
  Autocomplete,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from "@mui/material";

interface Area {
  label: string;
  governorate: string;
}

/** Moves the delivery address of an order Operations has not approved yet. */
export function AddressChangeDialog(props: {
  open: boolean;
  orderId: string;
  current: { area?: string; details?: string };
  areas: Area[];
  onClose: () => void;
  onDone: (ok: boolean, message: string) => void;
}) {
  const [area, setArea] = useState<Area | null>(null);
  const [details, setDetails] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!props.open) return;
    setArea(props.areas.find((a) => a.label === props.current.area) ?? null);
    setDetails(props.current.details ?? "");
  }, [props.open, props.orderId]);

  const valid = Boolean(area) && details.trim().length >= 3;

  async function save() {
    if (!area || !valid) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/b2c/orders/${encodeURIComponent(props.orderId)}/address`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ governorate: area.governorate, area: area.label, details: details.trim() }),
      });
      const data = await res.json();
      props.onDone(Boolean(data.ok), data.messageAr ?? "تعذر تعديل العنوان");
    } catch {
      props.onDone(false, "لم يتم إرسال التعديل. تأكد من الإنترنت وأعد المحاولة.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={props.open} onClose={props.onClose} fullWidth maxWidth="xs">
      <DialogTitle>تعديل عنوان التوصيل</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            متاح قبل موافقة العمليات فقط، وعندما لا تتغير أجرة التوصيل.
          </Typography>
          <Autocomplete
            options={props.areas}
            value={area}
            onChange={(_e, value) => setArea(value)}
            isOptionEqualToValue={(a, b) => a.label === b.label}
            renderInput={(params) => <TextField {...params} label="المنطقة" />}
          />
          <TextField label="العنوان التفصيلي" value={details} onChange={(e) => setDetails(e.target.value)} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose}>تراجع</Button>
        <Button variant="contained" disabled={!valid || saving} onClick={() => void save()}>
          حفظ العنوان
        </Button>
      </DialogActions>
    </Dialog>
  );
}
