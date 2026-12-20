import { createTheme } from "@mui/material/styles";
import { batkaTheme } from "./batkaTheme.ts";

/**
 * Applied only inside the merchant, operations and admin dashboards (Story 38).
 * One button height per size, rows that wrap instead of squeezing their buttons,
 * tables that scroll sideways, and dialogs that fit a small phone.
 */
export const dashboardTheme = createTheme(batkaTheme, {
  components: {
    MuiButton: {
      styleOverrides: {
        root: {
          minHeight: 40,
          paddingInline: 18,
          paddingBlock: 6,
          fontSize: "0.9rem",
          fontWeight: 700,
          lineHeight: 1.4,
          whiteSpace: "nowrap",
          flexShrink: 0,
        },
        sizeSmall: {
          minHeight: 36,
          paddingInline: 14,
          fontSize: "0.8125rem",
        },
        sizeLarge: {
          minHeight: 48,
          paddingInline: 24,
          fontSize: "1rem",
        },
        text: { paddingInline: 12 },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: { flexShrink: 0 },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { maxWidth: "100%" },
        label: { overflow: "hidden", textOverflow: "ellipsis" },
      },
    },
    MuiStack: {
      defaultProps: { useFlexGap: true },
      styleOverrides: {
        // A row that does not fit goes to the next line instead of crushing what is in it.
        root: { flexWrap: "wrap", minWidth: 0 },
      },
    },
    MuiTableContainer: {
      styleOverrides: {
        root: { maxWidth: "100%", overflowX: "auto", WebkitOverflowScrolling: "touch" },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: { paddingInline: 14, paddingBlock: 10, verticalAlign: "middle" },
      },
    },
    MuiTabs: {
      defaultProps: { variant: "scrollable", scrollButtons: "auto", allowScrollButtonsMobile: true },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          margin: 12,
          width: "calc(100% - 24px)",
          maxHeight: "calc(100% - 24px)",
        },
      },
    },
    MuiDialogTitle: {
      styleOverrides: { root: { overflowWrap: "anywhere", paddingInline: 20 } },
    },
    MuiDialogContent: {
      styleOverrides: { root: { paddingInline: 20 } },
    },
    MuiDialogActions: {
      styleOverrides: {
        root: { flexWrap: "wrap", gap: 8, padding: "12px 20px 16px", justifyContent: "flex-start" },
      },
    },
    MuiTypography: {
      styleOverrides: { root: { overflowWrap: "anywhere" } },
    },
  },
});
