import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, Card, CardContent, Chip, Stack, Typography } from "@mui/material";
import { useLiveRefresh } from "../hooks/useLiveRefresh.ts";

interface CourierRequest {
  requestId: string;
  kind: "MAINTENANCE" | "LEAVE" | "SHIFT_CHANGE";
  courierName: string;
  courierPhone: string;
  details: string;
  status: string;
  createdAt: string;
}

const KIND_LABELS = { MAINTENANCE: "صيانة", LEAVE: "إجازة", SHIFT_CHANGE: "تغيير شفت" };
const STATUS_LABELS: Record<string, string> = {
  NEW: "جديد",
  IN_PROGRESS: "قيد المعالجة",
  COMPLETED: "تمت المعالجة",
  PENDING: "بانتظار القرار",
  APPROVED: "تمت الموافقة",
  REJECTED: "مرفوض",
};
const OPEN = new Set(["NEW", "IN_PROGRESS", "PENDING"]);

/** Maintenance reports and leave requests sent by couriers (Story 27). */
export function CourierRequestsPanel() {
  const [items, setItems] = useState<CourierRequest[]>([]);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await (await fetch("/api/admin/courier-requests")).json();
      if (data.ok) setItems(data.requests);
    } catch {
      setMessage("تعذر الاتصال بالخادم");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefresh(() => void load());

  async function decide(requestId: string, status: "APPROVED" | "REJECTED" | "COMPLETED") {
    const res = await fetch(`/api/admin/courier-requests/${encodeURIComponent(requestId)}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    setMessage(data.messageAr ?? "تعذر تنفيذ القرار");
    await load();
  }

  return (
    <Card sx={{ borderRadius: 2 }}>
      <CardContent sx={{ p: 2.5 }}>
        <Typography variant="h6" fontWeight={700} gutterBottom>
          بلاغات الصيانة وطلبات الإجازة
        </Typography>
        {message && (
          <Alert severity="info" onClose={() => setMessage("")} sx={{ mb: 1.5 }}>
            {message}
          </Alert>
        )}
        <Stack spacing={1}>
          {items.length === 0 && (
            <Typography variant="body2" color="text.secondary">لا توجد بلاغات من المناديب.</Typography>
          )}
          {items.map((r) => (
            <Stack key={r.requestId} direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap
              sx={{ border: "1px solid #E2E8F0", borderRadius: 2, p: 1.5 }}>
              <Box sx={{ flex: 1, minWidth: 220 }}>
                <Typography variant="body2" fontWeight={700}>
                  {KIND_LABELS[r.kind]} · {r.courierName} · {r.courierPhone}
                </Typography>
                <Typography variant="body2">{r.details}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {new Date(r.createdAt).toLocaleString("ar-EG")}
                </Typography>
              </Box>
              <Chip size="small" label={STATUS_LABELS[r.status] ?? r.status} color={OPEN.has(r.status) ? "warning" : "default"} />
              {OPEN.has(r.status) && r.kind === "MAINTENANCE" && (
                <Button size="small" variant="contained" onClick={() => void decide(r.requestId, "COMPLETED")}>
                  تمت المعالجة
                </Button>
              )}
              {OPEN.has(r.status) && r.kind !== "MAINTENANCE" && (
                <>
                  <Button size="small" variant="contained" onClick={() => void decide(r.requestId, "APPROVED")}>
                    موافقة
                  </Button>
                  <Button size="small" variant="outlined" color="error" onClick={() => void decide(r.requestId, "REJECTED")}>
                    رفض
                  </Button>
                </>
              )}
            </Stack>
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}
