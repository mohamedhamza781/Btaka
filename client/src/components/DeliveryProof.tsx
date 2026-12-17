import { useState } from "react";
import { Alert, Box, Button } from "@mui/material";
import { PhotoCameraOutlined as PhotoIcon } from "@mui/icons-material";

/** The photo a courier took at delivery, loaded only when staff ask for it (Story 33). */
export function DeliveryProof({ orderId, status }: { orderId: string; status: string }) {
  const [state, setState] = useState<"idle" | "loading" | "none" | "failed" | string>("idle");
  if (status !== "DELIVERED") return null;

  async function load() {
    setState("loading");
    try {
      const data = await (await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/delivery-proof`)).json();
      setState(data.ok && data.photoUrl ? data.photoUrl : "none");
    } catch {
      setState("failed");
    }
  }

  if (state === "idle" || state === "loading" || state === "failed") {
    return (
      <Box>
        <Button size="small" variant="outlined" startIcon={<PhotoIcon />} disabled={state === "loading"} onClick={() => void load()}>
          عرض صورة التسليم
        </Button>
        {state === "failed" && (
          <Alert severity="warning" sx={{ mt: 1 }}>تعذر تحميل الصورة، حاول مرة أخرى.</Alert>
        )}
      </Box>
    );
  }
  if (state === "none") return <Alert severity="info">لم يرفع المندوب صورة لهذا التسليم.</Alert>;
  return (
    <Box
      component="img"
      src={state}
      alt="صورة التسليم"
      sx={{ width: "100%", maxHeight: 360, objectFit: "contain", borderRadius: 2, border: "1px solid #E2E8F0" }}
    />
  );
}
