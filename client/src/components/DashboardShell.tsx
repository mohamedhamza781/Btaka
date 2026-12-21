import { useState, type ReactNode } from "react";
import {
  AppBar,
  Box,
  Button,
  Divider,
  Drawer,
  GlobalStyles,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  ThemeProvider,
  Toolbar,
  Typography,
} from "@mui/material";
import { Logout as LogoutIcon, Menu as MenuIcon } from "@mui/icons-material";
import { logoutFromPortal } from "../utils/logout.ts";
import { BatkaLogo } from "./BatkaLogo.tsx";
import { dashboardTheme } from "../theme/dashboardTheme.ts";

export interface DashboardNavItem {
  id: string;
  label: string;
  icon: ReactNode;
}

interface DashboardShellProps {
  portalTitle: string;
  pageTitle: string;
  pageSubtitle: string;
  navItems: DashboardNavItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  userTitle: string;
  userSubtitle: string;
  logoutHref: string;
  headerAction?: ReactNode;
  children: ReactNode;
}

const DRAWER_WIDTH = 256;

const drawerPaperSx = {
  width: DRAWER_WIDTH,
  boxSizing: "border-box",
  border: "none",
  bgcolor: "#1D41A1",
  color: "#FFFFFF",
  height: "100vh",
  "@supports (height: 100dvh)": {
    height: "100dvh",
  },
  overflow: "hidden",
} as const;

/**
 * Shared responsive administrative shell enforcing an 8px spacing system,
 * clean white surfaces with subtle 1px borders, and flat #1D41A1 sidebar.
 */
export function DashboardShell({
  portalTitle,
  pageTitle,
  pageSubtitle,
  navItems,
  activeNavId,
  onSelectNav,
  userTitle,
  userSubtitle,
  logoutHref,
  headerAction,
  children,
}: DashboardShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const drawerContent = (
    <Box
      sx={{
        height: "100%",
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        bgcolor: "#1D41A1",
        color: "#FFFFFF",
        p: 2,
        overflow: "hidden",
      }}
    >
      <Stack direction="row" alignItems="center" spacing={1.5} sx={{ px: 1, py: 1.5, mb: 2, flexShrink: 0 }}>
        <BatkaLogo height={30} />
        <Typography variant="subtitle1" fontWeight={700} noWrap>
          {portalTitle}
        </Typography>
      </Stack>

      <Divider sx={{ borderColor: "rgba(255,255,255,0.14)", mb: 2, flexShrink: 0 }} />

      <List
        sx={{
          p: 0,
          flex: "1 1 auto",
          minHeight: 0,
          overflowY: "auto",
          overscrollBehavior: "contain",
          scrollbarWidth: "thin",
          scrollbarColor: "rgba(255,255,255,0.28) transparent",
          "&::-webkit-scrollbar": { width: 5 },
          "&::-webkit-scrollbar-thumb": {
            backgroundColor: "rgba(255,255,255,0.28)",
            borderRadius: 999,
          },
          "&::-webkit-scrollbar-track": { backgroundColor: "transparent" },
        }}
      >
        {navItems.map((item) => {
          const selected = item.id === activeNavId;
          return (
            <ListItemButton
              key={item.id}
              selected={selected}
              onClick={() => {
                onSelectNav(item.id);
                setMobileOpen(false);
              }}
              sx={{
                borderRadius: 999,
                mb: 0.75,
                py: 1.1,
                px: 2,
                color: selected ? "#1D41A1" : "rgba(255,255,255,0.9)",
                bgcolor: selected ? "#FFFFFF" : "transparent",
                "&.Mui-selected": {
                  bgcolor: "#FFFFFF",
                  color: "#1D41A1",
                  "&:hover": { bgcolor: "#FFFFFF" },
                },
                "&:hover": {
                  bgcolor: selected ? "#FFFFFF" : "rgba(255,255,255,0.12)",
                },
              }}
            >
              <ListItemIcon sx={{ color: "inherit", minWidth: 0 }}>{item.icon}</ListItemIcon>
              <ListItemText
                sx={{ m: 0, textAlign: "right" }}
                primary={
                  <Typography variant="body2" fontWeight={selected ? 700 : 500} align="right">
                    {item.label}
                  </Typography>
                }
              />
            </ListItemButton>
          );
        })}
      </List>

      <Divider sx={{ borderColor: "rgba(255,255,255,0.14)", my: 2, flexShrink: 0 }} />

      <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: "rgba(255,255,255,0.1)", mb: 1.5, flexShrink: 0 }}>
        <Typography variant="body2" fontWeight={700} noWrap>
          {userTitle}
        </Typography>
        <Typography variant="caption" sx={{ opacity: 0.85 }} display="block" noWrap>
          {userSubtitle}
        </Typography>
      </Box>

      <ListItemButton
        onClick={() => void logoutFromPortal(logoutHref)}
        sx={{
          borderRadius: 1.5,
          py: 1,
          px: 1.5,
          flexShrink: 0,
          color: "rgba(255,255,255,0.9)",
          "&:hover": { bgcolor: "rgba(255,255,255,0.1)" },
        }}
      >
        <ListItemIcon sx={{ color: "inherit", minWidth: 0 }}>
          <LogoutIcon fontSize="small" />
        </ListItemIcon>
        <ListItemText
          sx={{ m: 0, textAlign: "right" }}
          primary={
            <Typography variant="body2" align="right">
              تسجيل الخروج
            </Typography>
          }
        />
      </ListItemButton>
    </Box>
  );

  return (
    <ThemeProvider theme={dashboardTheme}>
      {/* The wide grey page scrollbar looked heavy next to the sidebar; scrolling itself still works. */}
      <GlobalStyles
        styles={{
          "html, body": { scrollbarWidth: "none", msOverflowStyle: "none" },
          "html::-webkit-scrollbar, body::-webkit-scrollbar": { display: "none", width: 0, height: 0 },
          "*": { scrollbarWidth: "thin", scrollbarColor: "#CBD5E1 transparent" },
        }}
      />
      <Box
        sx={{
          display: "flex",
          width: "100%",
          minHeight: "100vh",
          "@supports (min-height: 100dvh)": {
            minHeight: "100dvh",
          },
          bgcolor: "#F8FAFC",
          overflowX: "clip",
        }}
      >
        {/* Mobile Temporary Drawer */}
        <Drawer
          variant="temporary"
          anchor="right"
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          ModalProps={{ keepMounted: true }}
          sx={{
            display: { xs: "block", md: "none" },
            "& .MuiDrawer-paper": drawerPaperSx,
          }}
        >
          {drawerContent}
        </Drawer>

        {/* Desktop Permanent Drawer */}
        <Drawer
          variant="permanent"
          anchor="right"
          sx={{
            display: { xs: "none", md: "block" },
            width: DRAWER_WIDTH,
            flexShrink: 0,
            "& .MuiDrawer-paper": drawerPaperSx,
          }}
        >
          {drawerContent}
        </Drawer>

        {/* Main Content Pane */}
        <Box sx={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
          <AppBar
            position="sticky"
            color="inherit"
            elevation={0}
            sx={{
              bgcolor: "#FFFFFF",
              borderBottom: "1px solid #E2E8F0",
            }}
          >
            <Toolbar
              sx={{
                minHeight: 68,
                py: 1,
                px: { xs: 1.5, sm: 2, md: 4 },
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 1.5,
              }}
            >
              <Stack
                direction="row"
                alignItems="center"
                spacing={1.5}
                sx={{ minWidth: 0, flex: "1 1 220px", flexWrap: "nowrap" }}
              >
                <IconButton
                  onClick={() => setMobileOpen(true)}
                  sx={{ display: { md: "none" } }}
                  aria-label="Open navigation"
                >
                  <MenuIcon />
                </IconButton>
                <Box sx={{ minWidth: 0 }}>
                  <Typography
                    variant="h6"
                    fontWeight={700}
                    lineHeight={1.25}
                    sx={{ fontSize: { xs: "1rem", sm: "1.25rem" } }}
                  >
                    {pageTitle}
                  </Typography>
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: { xs: "none", sm: "block" } }}
                  >
                    {pageSubtitle}
                  </Typography>
                </Box>
              </Stack>
              <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0, maxWidth: "100%" }}>
                {headerAction}
                {/* Always visible, whatever the height of the screen. */}
                <Button
                  size="small"
                  variant="outlined"
                  color="inherit"
                  startIcon={<LogoutIcon fontSize="small" />}
                  onClick={() => void logoutFromPortal(logoutHref)}
                >
                  خروج
                </Button>
              </Stack>
            </Toolbar>
          </AppBar>

          <Box component="main" sx={{ flex: 1, minWidth: 0, p: { xs: 1.5, sm: 2, md: 4 } }}>
            {children}
          </Box>
        </Box>
      </Box>
    </ThemeProvider>
  );
}
