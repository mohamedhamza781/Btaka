import { Alert, Box, Button, Stack, Typography } from "@mui/material";
import type { QueuedOrder } from "../utils/outbox.ts";

/** Orders saved on the device that Operations have not received yet. */
export function PendingOrders({
  items,
  online,
  onRetry,
  onDiscard,
  bottomOffset = 16,
}: {
  items: QueuedOrder[];
  online: boolean;
  onRetry: () => void;
  onDiscard: (requestId: string) => void;
  /** Distance in px from the bottom edge; raised where a bottom navigation bar sits. */
  bottomOffset?: number;
}) {
  return (
    <Stack spacing={1}>
      {!online && (
        <Box
          role="status"
          aria-live="polite"
          sx={{
            position: "fixed",
            insetInline: 0,
            bottom: `calc(${bottomOffset}px + env(safe-area-inset-bottom, 0px))`,
            display: "flex",
            justifyContent: "center",
            pointerEvents: "none",
            zIndex: 1200,
          }}
        >
          <Stack
            direction="row"
            spacing={1}
            alignItems="center"
            sx={{
              bgcolor: "#0F172A",
              color: "#FFFFFF",
              borderRadius: 999,
              px: 2.25,
              py: 1,
              boxShadow: "0 8px 20px rgba(15, 23, 42, 0.35)",
              maxWidth: "calc(100% - 28px)",
            }}
          >
            <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: "#F59E0B", flexShrink: 0 }} />
            <Typography variant="body2" fontWeight={600} noWrap>
              لا يوجد اتصال بالإنترنت
            </Typography>
          </Stack>
        </Box>
      )}
      {items.map((item) => (
        <Alert
          key={item.requestId}
          severity={item.error ? "error" : "info"}
          sx={{ borderRadius: 2, alignItems: "center" }}
          action={
            <Stack direction="row" spacing={0.5}>
              {!item.error && (
                <Button size="small" onClick={onRetry} disabled={!online}>
                  أرسل الآن
                </Button>
              )}
              <Button size="small" color="error" onClick={() => onDiscard(item.requestId)}>
                حذف
              </Button>
            </Stack>
          }
        >
          <Box>
            <Typography variant="body2" fontWeight={700}>
              {item.error ? "تعذر إرسال الطلب" : "طلب محفوظ على جهازك — لم يصل للعمليات بعد"}
            </Typography>
            <Typography variant="caption" display="block">
              {item.summary}
            </Typography>
            {item.error && (
              <Typography variant="caption" color="error">
                {item.error}
              </Typography>
            )}
          </Box>
        </Alert>
      ))}
    </Stack>
  );
}
