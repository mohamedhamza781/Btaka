import { useSyncExternalStore } from "react";
import { Box, Button, Paper, Stack, Typography } from "@mui/material";
import {
  canPromptInstall,
  isInstalled,
  isIos,
  promptInstall,
  subscribeToInstall,
} from "../utils/pwa.ts";

/** Invites the visitor to install the app; stays visible until the app is installed. */
export function InstallAppPrompt() {
  const installable = useSyncExternalStore(subscribeToInstall, canPromptInstall);
  const manual = !installable && isIos();
  const open = !isInstalled() && (installable || manual);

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
      </Stack>
    </Paper>
  );

  // It takes its own space in the page, so it never covers content.
  return open ? <Box sx={{ display: "flex", justifyContent: "center", mt: 2 }}>{card}</Box> : null;
}
