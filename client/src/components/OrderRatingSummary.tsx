import { Rating, Stack, Typography } from "@mui/material";

export interface OrderRatingView {
  stars: number;
  courierStars: number | null;
  comment?: string;
}

/** The customer's rating of a delivered order, as staff see it (Story 28). */
export function OrderRatingSummary({ rating }: { rating?: OrderRatingView | null }) {
  if (!rating) {
    return <Typography variant="caption" color="text.secondary">لم يقيّم الزبون بعد</Typography>;
  }
  return (
    <Stack spacing={0.25}>
      {[
        ["الخدمة", rating.stars] as const,
        ["المندوب", rating.courierStars] as const,
      ].map(([label, value]) =>
        value ? (
          <Stack key={label} direction="row" spacing={0.5} alignItems="center">
            <Typography variant="caption" sx={{ minWidth: 44 }}>{label}</Typography>
            <Rating size="small" readOnly value={value} />
          </Stack>
        ) : null,
      )}
      {rating.comment && (
        <Typography variant="caption" color="text.secondary">{rating.comment}</Typography>
      )}
    </Stack>
  );
}
