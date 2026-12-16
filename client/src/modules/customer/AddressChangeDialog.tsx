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

interface CurrentAddress {
  area?: string;
  details?: string;
}

/** The area and street fields of one end of the trip. */
function useAddressFields() {
  const [area, setArea] = useState<Area | null>(null);
  const [details, setDetails] = useState("");
  return {
    area,
    setArea,
    details,
    setDetails,
    valid: Boolean(area) && details.trim().length >= 3,
    reset(current: CurrentAddress, areas: Area[]) {
      setArea(areas.find((a) => a.label === current.area) ?? null);
      setDetails(current.details ?? "");
    },
    value: () => ({ governorate: area?.governorate ?? "", area: area?.label ?? "", details: details.trim() }),
  };
}

function AddressFields(props: {
  title: string;
  areas: Area[];
  fields: ReturnType<typeof useAddressFields>;
}) {
  return (
    <Stack spacing={1.5}>
      <Typography variant="subtitle2" fontWeight={800}>
        {props.title}
      </Typography>
      <Autocomplete
        options={props.areas}
        value={props.fields.area}
        onChange={(_e, value) => props.fields.setArea(value)}
        isOptionEqualToValue={(a, b) => a.label === b.label}
        renderInput={(params) => <TextField {...params} label="المنطقة" />}
      />
      <TextField
        label="العنوان التفصيلي"
        value={props.fields.details}
        onChange={(e) => props.fields.setDetails(e.target.value)}
      />
    </Stack>
  );
}

/** Moves the pickup or delivery address of an order Operations has not approved yet. */
export function AddressChangeDialog(props: {
  open: boolean;
  orderId: string;
  pickup: CurrentAddress;
  delivery: CurrentAddress;
  areas: Area[];
  onClose: () => void;
  onDone: (ok: boolean, message: string) => void;
}) {
  const from = useAddressFields();
  const to = useAddressFields();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!props.open) return;
    from.reset(props.pickup, props.areas);
    to.reset(props.delivery, props.areas);
  }, [props.open, props.orderId]);

  const valid = from.valid && to.valid;

  async function save() {
    if (!valid) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/b2c/orders/${encodeURIComponent(props.orderId)}/address`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...to.value(), pickup: from.value() }),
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
      <DialogTitle>تعديل العناوين</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            متاح قبل موافقة العمليات فقط، وعندما لا تتغير أجرة التوصيل.
          </Typography>
          <AddressFields title="من (الاستلام)" areas={props.areas} fields={from} />
          <AddressFields title="إلى (التسليم)" areas={props.areas} fields={to} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose}>تراجع</Button>
        <Button variant="contained" disabled={!valid || saving} onClick={() => void save()}>
          حفظ
        </Button>
      </DialogActions>
    </Dialog>
  );
}
