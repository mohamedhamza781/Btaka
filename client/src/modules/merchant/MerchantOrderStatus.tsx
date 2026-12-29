import { Box, Chip, Stack, Typography } from "@mui/material";
import { merchantStageInfo, type MerchantStageOrder } from "../../utils/merchant-stages.ts";

const TONE_COLOR = {
  waiting: "#B45309",
  progress: "#1241B0",
  done: "#047857",
  stopped: "#B91C1C",
} as const;

/** The current stage of a store order, with a progress bar that fits the order's kind (urgent or normal). */
export function MerchantOrderStatus({ order }: { order: MerchantStageOrder }) {
  const info = merchantStageInfo(order);
  const urgent = order.serviceType === "EXPRESS";
  const color = TONE_COLOR[info.tone];
  const shown = Math.min(info.done + 1, info.steps.length);
  return (
    <Box sx={{ minWidth: { xs: 0, md: 230 } }}>
      <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" sx={{ mb: 0.5 }}>
        <Typography variant="body2" fontWeight={800} sx={{ color }}>
          {info.headline}
        </Typography>
        <Chip
          size="small"
          label={urgent ? "مستعجل" : "عادي (فرز)"}
          color={urgent ? "secondary" : "default"}
          variant={urgent ? "filled" : "outlined"}
          sx={{ fontWeight: 700, height: 22 }}
        />
      </Stack>
      <Box sx={{ display: "flex", gap: 0.5, mb: 0.5 }} aria-label={`المرحلة ${shown} من ${info.steps.length}`}>
        {info.steps.map((label, i) => (
          <Box
            key={label}
            title={label}
            sx={{
              flex: 1,
              height: 6,
              borderRadius: 3,
              bgcolor:
                info.tone === "stopped"
                  ? "#FECACA"
                  : i < info.done
                    ? info.tone === "done"
                      ? "#10B981"
                      : "#1241B0"
                    : i === info.done
                      ? "#93C5FD"
                      : "#E2E8F0",
            }}
          />
        ))}
      </Box>
      <Typography variant="caption" color="text.secondary" display="block">
        {info.tone === "stopped" || info.tone === "done" ? info.detail : `${shown} من ${info.steps.length} — ${info.detail}`}
      </Typography>
    </Box>
  );
}
