import { useEffect, useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";

export interface EditableOrderSummary {
  orderId: string;
  trackingNumber: string;
  status: string;
  senderAddress?: { area?: string; details?: string };
  recipient?: { address?: { area?: string; details?: string } };
  quote?: { feeAmount: number } | null;
}

interface OrderAddressEditDialogProps {
  open: boolean;
  order: EditableOrderSummary | null;
  zones: ReadonlyArray<{ id: string; name: string }>;
  onClose: () => void;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
}

const TERMINAL_STATUSES = new Set(["DELIVERED", "RETURNED_TO_SENDER", "CANCELLED"]);

export function canEditOrderAddress(status: string): boolean {
  return !TERMINAL_STATUSES.has(status);
}

export function OrderAddressEditDialog({
  open,
  order,
  zones,
  onClose,
  onSaved,
  onError,
}: OrderAddressEditDialogProps) {
  const [pickupArea, setPickupArea] = useState("");
  const [pickupDetails, setPickupDetails] = useState("");
  const [deliveryArea, setDeliveryArea] = useState("");
  const [deliveryDetails, setDeliveryDetails] = useState("");
  const [feeOverride, setFeeOverride] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!order || !open) return;
    setPickupArea(order.senderAddress?.area ?? "");
    setPickupDetails(order.senderAddress?.details ?? "");
    setDeliveryArea(order.recipient?.address?.area ?? "");
    setDeliveryDetails(order.recipient?.address?.details ?? "");
    setFeeOverride("");
  }, [order, open]);

  if (!order) return null;

  const zoneNames = new Set(zones.map((z) => z.name));
  const pickupOptions = pickupArea && !zoneNames.has(pickupArea) ? [pickupArea, ...zones.map((z) => z.name)] : zones.map((z) => z.name);
  const deliveryOptions =
    deliveryArea && !zoneNames.has(deliveryArea) ? [deliveryArea, ...zones.map((z) => z.name)] : zones.map((z) => z.name);

  async function handleSave() {
    if (!order) return;
    setSaving(true);
    try {
      const parsedOverride = feeOverride.trim() !== "" ? Number(feeOverride) : undefined;
      if (parsedOverride !== undefined && (!Number.isFinite(parsedOverride) || parsedOverride <= 0)) {
        onError("يرجى إدخال قيمة صحيحة للسعر المخصص أو تركه فارغاً للحساب التلقائي.");
        setSaving(false);
        return;
      }
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.orderId)}/address`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pickupArea: pickupArea || undefined,
          pickupDetails,
          deliveryArea: deliveryArea || undefined,
          deliveryDetails,
          ...(parsedOverride !== undefined ? { feeOverride: parsedOverride } : {}),
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        onError(data.messageAr ?? "تعذر تحديث عنوان الطلب");
        return;
      }
      onSaved(
        data.updated?.feeAmount != null
          ? `تم تحديث العنوان (${data.updated.fromArea} ← ${data.updated.toArea}) وإعادة احتساب السعر: ${data.updated.feeAmount} ₪`
          : data.messageAr ?? "تم تحديث العنوان بنجاح",
      );
      onClose();
    } catch {
      onError("تعذر الاتصال بالخادم لتحديث العنوان");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle fontWeight={800}>تعديل منطقة التوصيل وإعادة التسعير — {order.trackingNumber}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="caption" color="text.secondary">
            يُعاد احتساب رسوم التوصيل تلقائياً حسب تسعيرة المناطق المعتمدة، ويُشعَر الزبون والمندوب بالتحديث.
          </Typography>

          <FormControl fullWidth size="small">
            <InputLabel>منطقة الاستلام</InputLabel>
            <Select label="منطقة الاستلام" value={pickupArea} onChange={(e) => setPickupArea(e.target.value)}>
              {pickupOptions.map((name) => (
                <MenuItem key={name} value={name}>
                  {name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <TextField
            fullWidth
            size="small"
            label="تفاصيل عنوان الاستلام"
            value={pickupDetails}
            onChange={(e) => setPickupDetails(e.target.value)}
          />

          <FormControl fullWidth size="small">
            <InputLabel>منطقة التسليم</InputLabel>
            <Select label="منطقة التسليم" value={deliveryArea} onChange={(e) => setDeliveryArea(e.target.value)}>
              {deliveryOptions.map((name) => (
                <MenuItem key={name} value={name}>
                  {name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <TextField
            fullWidth
            size="small"
            label="تفاصيل عنوان التسليم"
            value={deliveryDetails}
            onChange={(e) => setDeliveryDetails(e.target.value)}
          />

          <TextField
            fullWidth
            size="small"
            type="number"
            label="سعر مخصص (₪) — اختياري"
            placeholder="اتركه فارغاً للحساب التلقائي حسب المناطق"
            value={feeOverride}
            onChange={(e) => setFeeOverride(e.target.value)}
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={onClose} disabled={saving}>
          إلغاء
        </Button>
        <Button variant="contained" onClick={() => void handleSave()} disabled={saving}>
          {saving ? "جاري الحفظ..." : "حفظ وتحديث السعر"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
