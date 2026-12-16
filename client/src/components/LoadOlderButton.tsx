import { Box, Button } from "@mui/material";

export function LoadOlderButton(props: { hasMore: boolean; loading: boolean; loadMore: () => void }) {
  if (!props.hasMore) return null;
  return (
    <Box sx={{ display: "flex", justifyContent: "center", mt: 2 }}>
      <Button variant="outlined" disabled={props.loading} onClick={props.loadMore}>
        {props.loading ? "جارٍ التحميل…" : "عرض طلبات أقدم"}
      </Button>
    </Box>
  );
}
