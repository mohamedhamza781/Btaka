import { useEffect, useState } from "react";
import { Alert, Box, Button, Stack, Typography } from "@mui/material";
import { ContentCopy as CopyIcon } from "@mui/icons-material";
import { useNotify } from "./NotificationProvider.tsx";

interface PaymentSettings {
  paymentBeneficiary: string;
  bankName: string;
  bankAccountNumber: string;
  walletName: string;
  walletNumber: string;
  paymentNoteAr?: string;
  paymentQr?: string | null;
  bankTransferEnabled: boolean;
  eWalletEnabled: boolean;
}

/** BATKA's account for the chosen transfer method, as staff set it. */
export function TransferDetails({ method }: { method: "BANK_CARD" | "E_WALLET" }) {
  const [settings, setSettings] = useState<PaymentSettings | null>(null);
  const [loaded, setLoaded] = useState(false);
  const { showToast } = useNotify();

  useEffect(() => {
    void (async () => {
      try {
        const data = await (await fetch("/api/b2c/payment-settings")).json();
        if (data.ok && data.paymentSettings) setSettings(data.paymentSettings);
      } catch {
        // The warning below covers a failed load.
      }
      setLoaded(true);
    })();
  }, []);

  if (!loaded) return null;

  const bank = method === "BANK_CARD";
  const enabled = bank ? settings?.bankTransferEnabled : settings?.eWalletEnabled;
  const account = enabled ? (bank ? settings?.bankAccountNumber : settings?.walletNumber) : "";
  if (!settings || !account) {
    return (
      <Alert severity="warning" sx={{ borderRadius: 2 }}>
        بيانات التحويل لهذه الطريقة غير متوفرة حالياً، يرجى اختيار طريقة أخرى أو مراسلة الإدارة.
      </Alert>
    );
  }

  return (
    <Box sx={{ p: 2, borderRadius: 3, border: "1px solid #E2E8F0", bgcolor: "#F8FAFC" }}>
      <Typography variant="subtitle2" fontWeight={800} gutterBottom>
        حوّل إلى حساب بتكه
      </Typography>
      <Stack spacing={0.75}>
        <Typography variant="body2">
          <strong>الجهة المستفيدة:</strong> {settings.paymentBeneficiary}
        </Typography>
        <Typography variant="body2">
          <strong>البنك / المحفظة:</strong> {bank ? settings.bankName : settings.walletName}
        </Typography>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="body2" fontWeight={700}>
            {account}
          </Typography>
          <Button
            size="small"
            startIcon={<CopyIcon fontSize="small" />}
            onClick={() => {
              void navigator.clipboard?.writeText(account);
              showToast("تم نسخ رقم الحساب/المحفظة", "success");
            }}
          >
            نسخ
          </Button>
        </Stack>
        {settings.paymentNoteAr && (
          <Typography variant="caption" color="text.secondary">
            {settings.paymentNoteAr}
          </Typography>
        )}
      </Stack>
      {settings.paymentQr && (
        <Box sx={{ textAlign: "center", mt: 1.5 }}>
          <Box component="img" src={settings.paymentQr} alt="رمز QR للدفع" sx={{ width: 180, maxWidth: "100%", objectFit: "contain" }} />
        </Box>
      )}
    </Box>
  );
}
