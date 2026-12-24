import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import { CurrencyText } from "../../components/TablePrimitives.tsx";
import { TransferDetails } from "../../components/TransferDetails.tsx";
import { useNotify } from "../../components/NotificationProvider.tsx";
import { readReceiptFileAsDataUrl } from "../../utils/imageReceipt.ts";

export interface PaymentNoticeTarget {
  orderId: string;
  trackingNumber: string;
  feeAmount: number;
}

type Method = "BANK_CARD" | "E_WALLET";

/** One order, one transfer notice: the store pays the delivery fee Operations set and uploads the proof. */
export function PaymentNoticeDialog({
  order,
  onClose,
  onDone,
}: {
  order: PaymentNoticeTarget | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { showToast } = useNotify();
  const [method, setMethod] = useState<Method>("BANK_CARD");
  const [image, setImage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setImage("");
    setMethod("BANK_CARD");
  }, [order?.orderId]);

  async function submit() {
    if (!order || !image || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/b2b/orders/${encodeURIComponent(order.orderId)}/payment-notice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentMethod: method, receiptUrl: image }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showToast(data.messageAr ?? "تعذر رفع إشعار الدفع", "error");
        return;
      }
      showToast(data.messageAr ?? "تم رفع إشعار الدفع", "success");
      onDone();
      onClose();
    } catch {
      showToast("لا يوجد اتصال، حاول مرة أخرى", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(order)} onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ fontWeight: 800 }}>رفع إشعار الدفع {order ? `· ${order.trackingNumber}` : ""}</DialogTitle>
      <DialogContent>
        {order && (
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Alert severity="info" sx={{ borderRadius: 2 }}>
              المبلغ المطلوب تحويله: <CurrencyText amount={order.feeAmount} />
            </Alert>
            <Box>
              <Typography variant="caption" color="text.secondary">
                طريقة التحويل
              </Typography>
              <Select fullWidth size="small" value={method} onChange={(e) => setMethod(e.target.value as Method)}>
                <MenuItem value="BANK_CARD">تحويل بنكي</MenuItem>
                <MenuItem value="E_WALLET">محفظة إلكترونية</MenuItem>
              </Select>
            </Box>
            <TransferDetails method={method} />
            <Button component="label" variant="outlined" color={image ? "success" : "primary"}>
              {image ? "تم اختيار الصورة، اضغط للتغيير" : "اختيار صورة إشعار التحويل"}
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    void readReceiptFileAsDataUrl(file).then(setImage).catch(() => showToast("يرجى اختيار صورة صالحة", "error"));
                  }
                  e.target.value = "";
                }}
              />
            </Button>
            {image && (
              <Box
                component="img"
                src={image}
                alt="إشعار الدفع"
                sx={{ maxHeight: 220, objectFit: "contain", borderRadius: 2, border: "1px solid #E2E8F0" }}
              />
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy}>
          إلغاء
        </Button>
        <Button variant="contained" onClick={() => void submit()} disabled={!image || busy}>
          {busy ? "جارٍ الرفع..." : "رفع الإشعار"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
