import type { ReactNode } from "react";
import { Box, TableCell, Typography, type SxProps, type Theme } from "@mui/material";

interface TableActionsCellProps {
  children: ReactNode;
  align?: "inherit" | "left" | "center" | "right" | "justify";
  sx?: SxProps<Theme>;
}

/**
 * Standardized table actions cell ensuring horizontal Flexbox grouping,
 * consistent 8px gap, vertical centering, and no unexpected wrapping.
 */
export function TableActionsCell({
  children,
  align = "left",
  sx,
}: TableActionsCellProps) {
  return (
    <TableCell
      align={align}
      sx={[
        { whiteSpace: "nowrap", width: "1%" },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      <Box
        sx={{
          display: "inline-flex",
          alignItems: "center",
          gap: 1,
          flexWrap: "nowrap",
        }}
      >
        {children}
      </Box>
    </TableCell>
  );
}

interface CurrencyTextProps {
  amount: number | string;
  currency?: string;
  color?: string;
}

/**
 * Keeps currency amount and symbol visually grouped on a single line.
 */
export function CurrencyText({
  amount,
  currency = "₪",
  color = "inherit",
}: CurrencyTextProps) {
  return (
    <Typography
      component="span"
      fontWeight={700}
      sx={{
        color,
        whiteSpace: "nowrap",
        fontVariantNumeric: "tabular-nums",
        display: "inline-flex",
        alignItems: "baseline",
        gap: 0.5,
      }}
    >
      <span>{amount}</span>
      <span>{currency}</span>
    </Typography>
  );
}
