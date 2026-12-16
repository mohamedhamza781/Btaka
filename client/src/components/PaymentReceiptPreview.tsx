import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { ReceiptLongOutlined as ReceiptIcon, ZoomIn as ZoomInIcon } from "@mui/icons-material";

export interface OrderPaymentInfo {
  transactionId: string;
  amount: number;
  currency: string;
  method: string;
  receiptUrl?: string | null;
  /** Lists omit the image; this says one exists to load. */
  hasReceipt?: boolean;
  paidAt?: string;
  /** Set when one transfer covers several parcels. */
  batch?: { size: number; total: number };
  status?: "PENDING_REVIEW" | "CONFIRMED" | "REJECTED";
}

const PAYMENT_STATUS = {
  PENDING_REVIEW: { label: "بانتظار تأكيد الدفع", color: "warning" },
  CONFIRMED: { label: "مدفوع", color: "success" },
  REJECTED: { label: "الدفع مرفوض", color: "error" },
} as const;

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
  if (!payment.receiptUrl && !payment.hasReceipt) {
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
      label={
        payment.status
          ? `${PAYMENT_STATUS[payment.status].label} · عرض الإشعار`
          : "عرض إشعار التحويل"
      }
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
  payment: listed,
  trackingNumber,
  orderId,
  onDecided,
}: {
  payment?: OrderPaymentInfo | null;
  trackingNumber?: string;
  orderId?: string;
  /** Called after Operations confirms or rejects, with the server message. */
  onDecided?: (message: string) => void;
}) {
  const [zoomOpen, setZoomOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState<{ orderId: string; url: string | null }>();

  const needsImage = Boolean(orderId && listed?.hasReceipt && !listed.receiptUrl);
  useEffect(() => {
    if (!needsImage || !orderId) return;
    void fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/receipt`)
      .then((res) => res.json())
      .then((data) => setLoaded({ orderId, url: data.receiptUrl ?? null }))
      .catch(() => setError("تعذر تحميل صورة الإشعار"));
  }, [orderId, needsImage]);

  const image = listed?.receiptUrl ?? (loaded && loaded.orderId === orderId ? loaded.url : null);
  const payment = listed && { ...listed, receiptUrl: image };
  const loadingImage = needsImage && !image && !error;

  async function decide(decision: "CONFIRMED" | "REJECTED") {
    if (!orderId) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/payment-decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note: note.trim() || undefined }),
      });
      const data = await res.json();
      if (data.ok) onDecided?.(data.messageAr);
      else setError(data.messageAr ?? "تعذر تسجيل القرار");
    } catch {
      setError("تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى");
    } finally {
      setBusy(false);
    }
  }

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
              color={
                payment.status
                  ? PAYMENT_STATUS[payment.status].color
                  : payment.receiptUrl ? "success" : "warning"
              }
              label={
                payment.status
                  ? PAYMENT_STATUS[payment.status].label
                  : payment.receiptUrl ? "مرفق صورة الإشعار" : "بدون صورة إشعار"
              }
            />
          ) : (
            <Chip size="small" label="غير مدفوع إلكترونياً" />
          )}
        </Stack>
        {payment?.batch && (
          <Alert severity="info" sx={{ mb: 1 }}>
            هذا الإشعار يغطي {payment.batch.size} طرود بمجموع {payment.batch.total} ₪، وقرارك يُطبّق عليها كلها.
          </Alert>
        )}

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
            ) : loadingImage ? (
              <Typography variant="caption" color="text.secondary">
                جاري تحميل صورة الإشعار...
              </Typography>
            ) : (
              <Typography variant="caption" color="warning.main" fontWeight={700}>
                لم يقم المرسل برفع صورة إشعار التحويل مع هذا الطلب.
              </Typography>
            )}

            {payment.status === "PENDING_REVIEW" && orderId && (
              <Stack spacing={1} sx={{ pt: 1 }}>
                <TextField
                  size="small"
                  label="ملاحظة (تظهر للزبون عند الرفض)"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <Stack direction="row" spacing={1}>
                  <Button variant="contained" color="success" disabled={busy} onClick={() => void decide("CONFIRMED")}>
                    تأكيد استلام الدفع
                  </Button>
                  <Button variant="outlined" color="error" disabled={busy} onClick={() => void decide("REJECTED")}>
                    رفض وإلغاء الطلب
                  </Button>
                </Stack>
                {error && (
                  <Typography variant="caption" color="error">
                    {error}
                  </Typography>
                )}
              </Stack>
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
