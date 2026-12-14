import { useState, useSyncExternalStore } from "react";
import { Box, Button, Paper, Snackbar, Stack, Typography } from "@mui/material";
import {
  canPromptInstall,
  isInstalled,
  isIos,
  promptInstall,
  subscribeToInstall,
} from "../utils/pwa.ts";

const DISMISSED_KEY = "batka_install_dismissed_at";
const QUIET_DAYS = 7;

function recentlyDismissed(): boolean {
  try {
    const at = Number(window.localStorage.getItem(DISMISSED_KEY) ?? 0);
    return Date.now() - at < QUIET_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

/** Invites the visitor to install the app; hidden once installed or recently dismissed. */
export function InstallAppPrompt() {
  const installable = useSyncExternalStore(subscribeToInstall, canPromptInstall);
  const [dismissed, setDismissed] = useState(recentlyDismissed);
  const manual = !installable && isIos();
  const open = !dismissed && !isInstalled() && (installable || manual);

  function dismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISSED_KEY, String(Date.now()));
    } catch {
      // Without storage the prompt simply returns on the next visit.
    }
  }

  // Placed at the bottom, raised to clear a bottom navigation bar.
  return (
    <Snackbar open={open} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      // Under the modal layer, so it never competes with an open dialog.
      sx={{ bottom: { xs: 84, sm: 24 }, zIndex: (theme) => theme.zIndex.modal - 1 }}
    >
      <Paper elevation={6} sx={{ p: 1.5, borderRadius: 3, maxWidth: 420, width: "100%" }}>
        <Stack direction="row" spacing={1.5} alignItems="center">
          <Box component="img" src="/icon-192.png" alt="" sx={{ width: 48, height: 48, borderRadius: 2 }} />
          <Box sx={{ flex: 1 }}>
            <Typography variant="subtitle2" fontWeight={800}>
              ثبّت تطبيق بتكه
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {manual
                ? "اضغط زر المشاركة في المتصفح، ثم «إضافة إلى الشاشة الرئيسية»."
                : "وصول أسرع لطلباتك من الشاشة الرئيسية."}
            </Typography>
          </Box>
        </Stack>
        <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ mt: 1 }}>
          <Button size="small" color="inherit" onClick={dismiss}>
            لاحقاً
          </Button>
          {!manual && (
            <Button size="small" variant="contained" onClick={() => void promptInstall()}>
              تثبيت
            </Button>
          )}
        </Stack>
      </Paper>
    </Snackbar>
  );
}
