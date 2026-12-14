import { createTheme } from "@mui/material/styles";

export const batkaTheme = createTheme({
  direction: "rtl",
  palette: {
    mode: "light",
    primary: {
      main: "#1241B0",
      dark: "#0C2F85",
      contrastText: "#FFFFFF",
    },
    secondary: {
      main: "#FFC700",
      contrastText: "#0F172A",
    },
    background: {
      default: "#F8FAFC",
      paper: "#FFFFFF",
    },
    text: {
      primary: "#0F172A",
      secondary: "#334155",
    },
    divider: "#E2E8F0",
  },
  typography: {
    fontFamily: '"IBM Plex Sans Arabic", "IBM Plex Sans", system-ui, sans-serif',
    h4: { fontWeight: 700 },
    h5: { fontWeight: 700 },
    h6: { fontWeight: 700 },
    button: { fontWeight: 600 },
  },
  shape: {
    borderRadius: 12,
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        // Browsers paint autofilled fields yellow or blue; delaying that paint keeps our background.
        "input:-webkit-autofill, textarea:-webkit-autofill, select:-webkit-autofill": {
          WebkitTextFillColor: "#0F172A",
          caretColor: "#0F172A",
          transition: "background-color 600000s 0s, color 600000s 0s !important",
        },
      },
    },
    MuiCard: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: {
          border: "1px solid #E2E8F0",
        },
      },
    },
    MuiStack: {
      defaultProps: { useFlexGap: true },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: {
          gap: 10,
          alignItems: "center",
          textAlign: "right",
        },
      },
    },
    MuiListItemIcon: {
      styleOverrides: {
        root: {
          minWidth: 0,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
        },
      },
    },
    MuiListItemText: {
      styleOverrides: {
        root: {
          margin: 0,
          textAlign: "right",
        },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          textTransform: "none",
          borderRadius: 10,
          gap: 8,
          display: "inline-flex",
          alignItems: "center",
        },
        startIcon: {
          margin: 0,
          display: "inline-flex",
          alignItems: "center",
        },
        endIcon: {
          margin: 0,
          display: "inline-flex",
          alignItems: "center",
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          gap: 6,
          alignItems: "center",
        },
        icon: {
          margin: 0,
          display: "inline-flex",
          alignItems: "center",
        },
        deleteIcon: {
          margin: 0,
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          gap: 8,
          alignItems: "center",
        },
        iconWrapper: {
          margin: 0,
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: {
          gap: 8,
          alignItems: "center",
        },
        icon: {
          margin: 0,
          padding: 0,
          display: "flex",
          alignItems: "center",
        },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          gap: 8,
          alignItems: "center",
        },
      },
    },
    MuiInputBase: {
      styleOverrides: {
        root: {
          gap: 8,
        },
        input: {
          textAlign: "right",
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          paddingInline: 14,
          gap: 8,
        },
        input: {
          padding: "14px 0",
          textAlign: "right",
        },
        inputSizeSmall: {
          padding: "8.5px 0",
        },
        notchedOutline: {
          textAlign: "right",
        },
      },
    },
    MuiInputLabel: {
      styleOverrides: {
        outlined: {
          left: "auto",
          right: 0,
          transformOrigin: "top right",
          transform: "translate(-14px, 15px) scale(1)",
          "&.MuiInputLabel-sizeSmall": {
            transform: "translate(-14px, 9px) scale(1)",
          },
          "&.MuiInputLabel-shrink, &.Mui-focused": {
            transformOrigin: "top right",
            transform: "translate(-14px, -9px) scale(0.75)",
          },
        },
      },
    },
    MuiSelect: {
      styleOverrides: {
        select: {
          textAlign: "right",
          paddingRight: "0 !important",
          paddingLeft: "28px !important",
        },
        icon: {
          right: "auto",
          left: 10,
        },
      },
    },
    MuiInputAdornment: {
      styleOverrides: {
        root: {
          margin: 0,
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        edgeEnd: {
          marginRight: 0,
          marginInlineEnd: -4,
        },
        edgeStart: {
          marginLeft: 0,
          marginInlineStart: -4,
        },
      },
    },
    MuiFormLabel: {
      styleOverrides: {
        root: {
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
        },
      },
    },
    MuiFormHelperText: {
      styleOverrides: {
        root: {
          textAlign: "right",
          marginInline: 14,
        },
      },
    },
    MuiSvgIcon: {
      styleOverrides: {
        fontSizeMedium: {
          fontSize: 20,
        },
        fontSizeSmall: {
          fontSize: 18,
        },
      },
    },
    MuiTableContainer: {
      styleOverrides: {
        root: {
          width: "100%",
          overflowX: "auto",
          borderRadius: 12,
          border: "1px solid #E2E8F0",
        },
      },
    },
    MuiTable: {
      styleOverrides: {
        root: {
          width: "100%",
          borderCollapse: "separate",
          borderSpacing: 0,
        },
      },
    },
    MuiTableHead: {
      styleOverrides: {
        root: {
          backgroundColor: "#F8FAFC",
        },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: {
          "&:last-child td": {
            borderBottom: 0,
          },
        },
        head: {
          height: 48,
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: {
          paddingInline: 16,
          paddingBlock: 10,
          verticalAlign: "middle",
          textAlign: "start",
          borderBottom: "1px solid #E2E8F0",
          fontVariantNumeric: "tabular-nums",
        },
        head: {
          height: 48,
          paddingBlock: 0,
          fontWeight: 700,
          fontSize: "0.8125rem",
          color: "#334155",
          backgroundColor: "#F8FAFC",
          whiteSpace: "nowrap",
        },
        body: {
          height: 54,
          fontSize: "0.875rem",
        },
        alignCenter: {
          textAlign: "center",
        },
        alignRight: {
          textAlign: "right",
        },
        alignLeft: {
          textAlign: "left",
        },
      },
    },
    MuiStepConnector: {
      styleOverrides: {
        alternativeLabel: {
          top: 10,
          left: "calc(50% + 16px)",
          right: "calc(-50% + 16px)",
        },
        line: {
          borderColor: "#E2E8F0",
          borderTopWidth: 2,
          borderRadius: 2,
        },
      },
    },
  },
});
