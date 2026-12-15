import { Alert, Box, Button, Stack, Typography } from "@mui/material";
import type { QueuedOrder } from "../utils/outbox.ts";

/** Orders saved on the device that Operations have not received yet. */
export function PendingOrders({
  items,
  online,
  onRetry,
  onDiscard,
}: {
  items: QueuedOrder[];
  online: boolean;
  onRetry: () => void;
  onDiscard: (requestId: string) => void;
}) {
  return (
    <Stack spacing={1}>
      {!online && (
        <Alert severity="warning" sx={{ borderRadius: 2 }}>
          لا يوجد اتصال بالإنترنت. ما تغلق التطبيق قبل ما يرجع الاتصال لحتى تنرسل طلباتك.
        </Alert>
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
