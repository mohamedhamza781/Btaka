import { useState } from "react";
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from "@mui/material";
import { ReceiptLongOutlined as ReceiptIcon, ZoomIn as ZoomInIcon } from "@mui/icons-material";

export interface OrderPaymentInfo {
  transactionId: string;
  amount: number;
  currency: string;
  method: string;
  receiptUrl?: string | null;
  paidAt?: string;
}

function translatePaymentMethod(method: string): string {
  if (method === "E_WALLET") return "محفظة إلكترونية";
  if (method === "BANK_CARD") return "تحويل بنكي / بطاقة";
  return method;
}

/**
 * Compact inline badge/thumbnail for order tables so Admin & Ops can spot
 * orders with attached transfer receipt images at a glance.
 */
export function PaymentReceiptBadge({
  payment,
  onInspect,
}: {
  payment?: OrderPaymentInfo | null;
  onInspect?: () => void;
}) {
  if (!payment) {
    return (
      <Typography variant="caption" color="text.secondary">
        بدون إيصال
      </Typography>
    );
  }
  if (!payment.receiptUrl) {
    return (
      <Chip
        size="small"
        variant="outlined"
        label={`${translatePaymentMethod(payment.method)} (بدون صورة)`}
      />
    );
  }
  return (
    <Chip
      size="small"
      color="primary"
      variant="outlined"
      icon={<ReceiptIcon fontSize="small" />}
      label="عرض إشعار التحويل"
      onClick={onInspect}
      sx={{ cursor: onInspect ? "pointer" : "default", fontWeight: 700 }}
    />
  );
}

/**
 * Full payment verification block for Admin & Operations order detail dialogs,
 * including method, transaction ID, amount, and click-to-zoom receipt image.
 */
export function PaymentReceiptSection({
  payment,
  trackingNumber,
}: {
  payment?: OrderPaymentInfo | null;
  trackingNumber?: string;
}) {
  const [zoomOpen, setZoomOpen] = useState(false);

  return (
    <>
      <Box sx={{ p: 1.75, borderRadius: 2, bgcolor: "#F8FAFC", border: "1px solid #E2E8F0" }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
          <Typography variant="subtitle2" fontWeight={800}>
            إثبات الدفع وإشعار التحويل
          </Typography>
          {payment ? (
            <Chip
              size="small"
              color={payment.receiptUrl ? "success" : "warning"}
              label={payment.receiptUrl ? "مرفق صورة الإشعار" : "بدون صورة إشعار"}
            />
          ) : (
            <Chip size="small" label="غير مدفوع إلكترونياً" />
          )}
        </Stack>

        {!payment ? (
          <Typography variant="body2" color="text.secondary">
            لا توجد معاملة دفع إلكتروني مسجلة لهذا الطلب.
          </Typography>
        ) : (
          <Stack spacing={1}>
            <Typography variant="body2">
              <strong>طريقة الدفع:</strong> {translatePaymentMethod(payment.method)} ·{" "}
              <strong>المبلغ:</strong> {payment.amount} ₪
            </Typography>
            <Typography variant="caption" color="text.secondary">
              رقم المعاملة: {payment.transactionId}
              {payment.paidAt ? ` · ${new Date(payment.paidAt).toLocaleString("ar-EG")}` : ""}
            </Typography>

            {payment.receiptUrl ? (
              <Box sx={{ mt: 1 }}>
                <Box
                  component="img"
                  src={payment.receiptUrl}
                  alt={`إشعار التحويل ${trackingNumber ?? ""}`}
                  onClick={() => setZoomOpen(true)}
                  sx={{
                    width: "100%",
                    maxHeight: 240,
                    objectFit: "contain",
                    borderRadius: 2,
                    border: "1px solid #CBD5E1",
                    bgcolor: "#FFFFFF",
                    cursor: "zoom-in",
                  }}
                />
                <Button
                  size="small"
                  startIcon={<ZoomInIcon />}
                  onClick={() => setZoomOpen(true)}
                  sx={{ mt: 0.75 }}
                >
                  تكبير صورة الإشعار للتحقق
                </Button>
              </Box>
            ) : (
              <Typography variant="caption" color="warning.main" fontWeight={700}>
                لم يقم المرسل برفع صورة إشعار التحويل مع هذا الطلب.
              </Typography>
            )}
          </Stack>
        )}
      </Box>

      {payment?.receiptUrl && (
        <Dialog open={zoomOpen} onClose={() => setZoomOpen(false)} maxWidth="md" fullWidth>
          <DialogTitle fontWeight={800}>
            صورة إشعار التحويل — {trackingNumber || payment.transactionId}
          </DialogTitle>
          <DialogContent sx={{ textAlign: "center", bgcolor: "#F8FAFC", py: 2 }}>
            <Box
              component="img"
              src={payment.receiptUrl}
              alt="إشعار التحويل بالحجم الكامل"
              sx={{
                maxWidth: "100%",
                maxHeight: "75vh",
                objectFit: "contain",
                borderRadius: 2,
              }}
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setZoomOpen(false)}>إغلاق</Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
