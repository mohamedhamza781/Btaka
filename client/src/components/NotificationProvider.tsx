import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogContent,
  Grow,
  Snackbar,
  Stack,
  Typography,
} from "@mui/material";
import {
  CheckCircleOutline as SuccessIcon,
  ContentCopyOutlined as CopyIcon,
  ErrorOutline as ErrorIcon,
  InfoOutlined as InfoIcon,
  WarningAmberOutlined as WarningIcon,
} from "@mui/icons-material";

export type NotificationKind = "success" | "error" | "warning" | "info";

export interface DialogNotificationOptions {
  kind: NotificationKind;
  title: string;
  message: string;
  referenceLabel?: string;
  referenceValue?: string;
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
  closeLabel?: string;
}

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
}

interface NotificationContextValue {
  showDialog: (opts: DialogNotificationOptions) => void;
  showConfirm: (opts: ConfirmDialogOptions) => void;
  showToast: (message: string, severity?: NotificationKind) => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function useNotify(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error("useNotify must be used inside NotificationProvider");
  }
  return ctx;
}

/**
 * Global notification & dialog system providing:
 * - Persistent centered modal dialogs for success, error, and warning acknowledgments
 * - Highlighted tracking/reference box with copy-to-clipboard
 * - Confirmation dialogs for destructive actions
 * - Lightweight Snackbar toasts for brief informational updates
 */
export function NotificationProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<DialogNotificationOptions | null>(null);
  const [confirm, setConfirm] = useState<ConfirmDialogOptions | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [toast, setToast] = useState<{ message: string; severity: NotificationKind } | null>(null);

  const showToast = useCallback((message: string, severity: NotificationKind = "info") => {
    setToast({ message, severity });
  }, []);

  const showDialog = useCallback((opts: DialogNotificationOptions) => {
    setDialog((prev) => {
      // Prevent duplicate dialogs for the exact same operation
      if (
        prev &&
        prev.kind === opts.kind &&
        prev.title === opts.title &&
        prev.message === opts.message &&
        prev.referenceValue === opts.referenceValue
      ) {
        return prev;
      }
      return opts;
    });
  }, []);

  const showConfirm = useCallback((opts: ConfirmDialogOptions) => {
    setConfirm(opts);
  }, []);

  const dialogIcon = dialog ? (
    dialog.kind === "success" ? (
      <SuccessIcon color="success" sx={{ fontSize: 30 }} />
    ) : dialog.kind === "error" ? (
      <ErrorIcon color="error" sx={{ fontSize: 30 }} />
    ) : dialog.kind === "warning" ? (
      <WarningIcon color="warning" sx={{ fontSize: 30 }} />
    ) : (
      <InfoIcon color="primary" sx={{ fontSize: 30 }} />
    )
  ) : null;

  return (
    <NotificationContext.Provider value={{ showDialog, showConfirm, showToast }}>
      {children}

      {/* Important Success / Error / Warning Modal Dialog */}
      <Dialog
        open={Boolean(dialog)}
        onClose={() => setDialog(null)}
        TransitionComponent={Grow}
        slotProps={{
          backdrop: {
            sx: {
              bgcolor: "rgba(15, 23, 42, 0.42)",
              backdropFilter: "blur(3px)",
            },
          },
        }}
        PaperProps={{
          sx: {
            width: "calc(100% - 32px)",
            maxWidth: 420,
            borderRadius: 3.5,
            p: 1,
          },
        }}
      >
        {dialog && (
          <DialogContent sx={{ p: 3, textAlign: "center" }}>
            <Box
              sx={{
                width: 58,
                height: 58,
                borderRadius: "50%",
                bgcolor: "#EEF3FB",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                mb: 2,
              }}
            >
              {dialogIcon}
            </Box>

            <Typography variant="h6" fontWeight={800} gutterBottom>
              {dialog.title}
            </Typography>

            <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.65, mb: 2 }}>
              {dialog.message}
            </Typography>

            {dialog.referenceValue && (
              <Box
                sx={{
                  p: 1.75,
                  mb: 2.5,
                  borderRadius: 2.5,
                  bgcolor: "#F8FAFC",
                  border: "1px solid #E2E8F0",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 1.5,
                  textAlign: "start",
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  {dialog.referenceLabel && (
                    <Typography variant="caption" color="text.secondary" display="block">
                      {dialog.referenceLabel}
                    </Typography>
                  )}
                  <Typography
                    variant="subtitle2"
                    fontWeight={800}
                    color="primary"
                    sx={{ fontVariantNumeric: "tabular-nums", wordBreak: "break-all" }}
                  >
                    {dialog.referenceValue}
                  </Typography>
                </Box>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<CopyIcon />}
                  onClick={() => {
                    void navigator.clipboard?.writeText(dialog.referenceValue ?? "");
                    showToast("تم النسخ إلى الحافظة", "success");
                  }}
                  sx={{ flexShrink: 0 }}
                >
                  نسخ
                </Button>
              </Box>
            )}

            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={1.25}
              justifyContent="center"
            >
              {dialog.primaryActionLabel && dialog.onPrimaryAction && (
                <Button
                  fullWidth
                  variant="contained"
                  color={dialog.kind === "error" ? "error" : "primary"}
                  onClick={() => {
                    const cb = dialog.onPrimaryAction;
                    setDialog(null);
                    cb?.();
                  }}
                >
                  {dialog.primaryActionLabel}
                </Button>
              )}
              <Button
                fullWidth
                variant={dialog.primaryActionLabel ? "outlined" : "contained"}
                color={
                  dialog.primaryActionLabel
                    ? "inherit"
                    : dialog.kind === "error"
                      ? "error"
                      : "primary"
                }
                onClick={() => setDialog(null)}
              >
                {dialog.closeLabel ?? "حسناً"}
              </Button>
            </Stack>
          </DialogContent>
        )}
      </Dialog>

      {/* Destructive Action Confirmation Dialog */}
      <Dialog
        open={Boolean(confirm)}
        onClose={() => {
          if (!confirmBusy) setConfirm(null);
        }}
        TransitionComponent={Grow}
        slotProps={{
          backdrop: {
            sx: {
              bgcolor: "rgba(15, 23, 42, 0.42)",
              backdropFilter: "blur(3px)",
            },
          },
        }}
        PaperProps={{
          sx: {
            width: "calc(100% - 32px)",
            maxWidth: 400,
            borderRadius: 3.5,
            p: 1,
          },
        }}
      >
        {confirm && (
          <DialogContent sx={{ p: 3, textAlign: "center" }}>
            <Box
              sx={{
                width: 56,
                height: 56,
                borderRadius: "50%",
                bgcolor: "#EEF3FB",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                mb: 2,
              }}
            >
              <WarningIcon color={confirm.destructive ? "error" : "warning"} sx={{ fontSize: 28 }} />
            </Box>

            <Typography variant="h6" fontWeight={800} gutterBottom>
              {confirm.title}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.65, mb: 2.5 }}>
              {confirm.message}
            </Typography>

            <Stack direction="row" spacing={1.25}>
              <Button
                fullWidth
                variant="outlined"
                disabled={confirmBusy}
                onClick={() => setConfirm(null)}
              >
                {confirm.cancelLabel ?? "إلغاء"}
              </Button>
              <Button
                fullWidth
                variant="contained"
                color={confirm.destructive ? "error" : "primary"}
                disabled={confirmBusy}
                onClick={() => {
                  void (async () => {
                    setConfirmBusy(true);
                    try {
                      await confirm.onConfirm();
                      setConfirm(null);
                    } finally {
                      setConfirmBusy(false);
                    }
                  })();
                }}
              >
                {confirm.confirmLabel ?? "تأكيد"}
              </Button>
            </Stack>
          </DialogContent>
        )}
      </Dialog>

      {/* Lightweight Toast for Brief Informational Updates */}
      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={3200}
        onClose={() => setToast(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        {toast ? (
          <Alert
            severity={toast.severity}
            variant="filled"
            onClose={() => setToast(null)}
            sx={{ borderRadius: 2.5, fontWeight: 700 }}
          >
            {toast.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </NotificationContext.Provider>
  );
}
