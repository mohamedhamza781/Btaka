import { useState, useSyncExternalStore } from "react";
import { Box, Button, IconButton, Paper, Snackbar, Stack, Typography } from "@mui/material";
import { Close as CloseIcon } from "@mui/icons-material";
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
export function InstallAppPrompt({ inline = false }: { inline?: boolean }) {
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

  const card = (
    <Paper elevation={4} sx={{ px: 1.25, py: 0.75, borderRadius: 99, mx: "auto" }}>
      <Stack direction="row" spacing={1} alignItems="center">
        <Box component="img" src="/icon-192.png" alt="" sx={{ width: 28, height: 28, borderRadius: 1.5 }} />
        <Typography variant="caption" fontWeight={700} sx={{ maxWidth: 230 }}>
          {manual ? "للتثبيت: زر المشاركة ثم «إضافة إلى الشاشة الرئيسية»" : "ثبّت تطبيق بتكه"}
        </Typography>
        {!manual && (
          <Button
            size="small"
            variant="contained"
            onClick={() => void promptInstall()}
            sx={{ minWidth: 0, py: 0.25, px: 1.5, fontSize: "0.75rem", borderRadius: 99 }}
          >
            تثبيت
          </Button>
        )}
        <IconButton size="small" aria-label="لاحقاً" onClick={dismiss}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </Stack>
    </Paper>
  );

  // Inline pages give it its own space, so it never covers their content.
  if (inline) return open ? <Box sx={{ display: "flex", justifyContent: "center", mt: 2 }}>{card}</Box> : null;

  // Elsewhere it floats at the bottom, clear of a bottom navigation bar and under dialogs.
  return (
    <Snackbar
      open={open}
      anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      sx={{ bottom: { xs: 84, sm: 24 }, zIndex: (theme) => theme.zIndex.modal - 1 }}
    >
      {card}
    </Snackbar>
  );
}
