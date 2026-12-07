import type { ReactNode } from "react";
import { Box, type SxProps, type Theme } from "@mui/material";

export type IconTextVariant = "default" | "small" | "nav" | "heading" | "label";

const GAP_BY_VARIANT: Record<IconTextVariant, string> = {
  default: "8px",
  small: "6px",
  nav: "10px",
  heading: "10px",
  label: "8px",
};

interface IconTextProps {
  icon: ReactNode;
  children: ReactNode;
  variant?: IconTextVariant;
  fullWidth?: boolean;
  sx?: SxProps<Theme>;
}

/**
 * Standardized inline icon + text wrapper using Flexbox and logical CSS gap.
 * Guarantees consistent vertical centering and RTL/LTR symmetry across all dashboards.
 */
export function IconText({
  icon,
  children,
  variant = "default",
  fullWidth = false,
  sx,
}: IconTextProps) {
  return (
    <Box
      sx={[
        {
          display: fullWidth ? "flex" : "inline-flex",
          alignItems: "center",
          gap: GAP_BY_VARIANT[variant],
          minWidth: 0,
          "& > svg": {
            flexShrink: 0,
            fontSize: variant === "small" ? 18 : 20,
          },
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      {icon}
      <Box component="span" sx={{ display: "inline-flex", alignItems: "center", minWidth: 0 }}>
        {children}
      </Box>
    </Box>
  );
}
