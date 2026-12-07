import type { ReactNode } from "react";
import { Box, Card, CardContent, Typography } from "@mui/material";

export interface KpiStatCardProps {
  /** Metric title displayed in the fixed header slot. */
  title: string;
  /** Main numerical or status value. */
  value: string | number;
  /** Optional unit or suffix rendered inline with consistent spacing. */
  unit?: string;
  /** Optional supporting description; height is reserved even when omitted. */
  description?: string;
  /** Optional icon rendered inside a standardized circular badge. */
  icon?: ReactNode;
  /** Semantic color for the main numerical value. */
  valueColor?: "text.primary" | "primary.main" | "success.main" | "warning.main" | "error.main";
  /** Optional variant for compact mobile 2-column layouts while keeping uniform row height. */
  compact?: boolean;
}

/**
 * Standardized KPI / Statistic card shared across all Batka dashboards.
 * Enforces identical dimensions, padding, typography hierarchy, and reserved slots
 * regardless of title length, value size, or presence of a description/icon.
 */
export function KpiStatCard({
  title,
  value,
  unit,
  description,
  icon,
  valueColor = "text.primary",
  compact = false,
}: KpiStatCardProps) {
  return (
    <Card
      sx={{
        borderRadius: 3,
        height: "100%",
        minHeight: compact ? 124 : 140,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <CardContent
        sx={{
          p: 2.5,
          "&:last-child": { pb: 2.5 },
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: 1,
          minWidth: 0,
        }}
      >
        {/* Header slot: fixed height so title position never shifts */}
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1.5,
            minHeight: compact ? 36 : 44,
            minWidth: 0,
          }}
        >
          <Typography
            variant="body2"
            color="text.secondary"
            fontWeight={600}
            title={title}
            sx={{
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              minWidth: 0,
              flex: 1,
            }}
          >
            {title}
          </Typography>

          {icon ? (
            <Box
              sx={{
                width: compact ? 36 : 44,
                height: compact ? 36 : 44,
                borderRadius: "50%",
                bgcolor: "#EEF3FB",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              {icon}
            </Box>
          ) : null}
        </Box>

        {/* Primary numerical value slot */}
        <Box
          sx={{
            display: "flex",
            alignItems: "baseline",
            gap: 0.75,
            minWidth: 0,
          }}
        >
          <Typography
            variant={compact ? "h5" : "h4"}
            fontWeight={800}
            sx={{
              color: valueColor,
              fontVariantNumeric: "tabular-nums",
              lineHeight: 1.15,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {value}
          </Typography>
          {unit ? (
            <Typography
              variant="body2"
              fontWeight={700}
              sx={{
                color: valueColor,
                flexShrink: 0,
              }}
            >
              {unit}
            </Typography>
          ) : null}
        </Box>

        {/* Supporting description slot: always reserves height for uniform card geometry */}
        <Typography
          variant="caption"
          color="text.secondary"
          title={description}
          sx={{
            minHeight: 18,
            lineHeight: "18px",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            display: "block",
          }}
        >
          {description ?? "\u00A0"}
        </Typography>
      </CardContent>
    </Card>
  );
}

export interface KpiGridProps {
  children: ReactNode;
  /** Number of columns at desktop/tablet/mobile breakpoints. */
  columns?: {
    xs?: number;
    sm?: number;
    md?: number;
    lg?: number;
  };
  sx?: Record<string, unknown>;
}

/**
 * Equal-height CSS Grid wrapper for KpiStatCard instances.
 */
export function KpiGrid({
  children,
  columns = { xs: 1, sm: 2, lg: 4 },
  sx,
}: KpiGridProps) {
  return (
    <Box
      sx={{
        display: "grid",
        gap: 2,
        gridAutoRows: "1fr",
        alignItems: "stretch",
        gridTemplateColumns: {
          xs: `repeat(${columns.xs ?? 1}, minmax(0, 1fr))`,
          ...(columns.sm ? { sm: `repeat(${columns.sm}, minmax(0, 1fr))` } : {}),
          ...(columns.md ? { md: `repeat(${columns.md}, minmax(0, 1fr))` } : {}),
          ...(columns.lg ? { lg: `repeat(${columns.lg}, minmax(0, 1fr))` } : {}),
        },
        ...sx,
      }}
    >
      {children}
    </Box>
  );
}
