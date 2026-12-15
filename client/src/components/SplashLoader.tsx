import { Box, Typography } from "@mui/material";

/**
 * Seamless full-screen animated Splash / Loading screen for BATKA.
 * Uses the exact official logo asset over its matching #1D41A1 backdrop
 * so there is zero visible box or border around the logo.
 */
export function SplashLoader() {
  // The same screen was already showing from the page itself, so skip the entrance animation.
  const alreadyShown = typeof window !== "undefined" && window.__bootSplash === true;
  return (
    <Box
      sx={{
        minHeight: "100vh",
        bgcolor: "#1D41A1",
        color: "#FFFFFF",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        px: 3,
        textAlign: "center",
        "@keyframes glideIn": {
          "0%": { opacity: 0, transform: "translateX(24px) scale(0.94)" },
          "100%": { opacity: 1, transform: "translateX(0) scale(1)" },
        },
        "@keyframes floatLogo": {
          "0%, 100%": { transform: "translateY(0px)" },
          "50%": { transform: "translateY(-6px)" },
        },
        "@keyframes shimmerBar": {
          "0%": { transform: "translateX(100%)" },
          "100%": { transform: "translateX(-100%)" },
        },
      }}
    >
      <Box sx={{ animation: alreadyShown ? "none" : "glideIn 0.65s cubic-bezier(0.22, 1, 0.36, 1) forwards" }}>
        <Box
          component="img"
          src="/batka-logo.png"
          alt="BATKA"
          sx={{
            width: 240,
            height: "auto",
            display: "block",
            animation: "floatLogo 2.2s ease-in-out infinite",
          }}
        />
      </Box>

      <Typography variant="subtitle1" fontWeight={700} sx={{ mt: 1, mb: 3, opacity: 0.94 }}>
        أسرع توصيل .. لكل مكان
      </Typography>

      <Box
        sx={{
          width: 170,
          height: 4,
          borderRadius: 999,
          bgcolor: "rgba(255, 255, 255, 0.22)",
          overflow: "hidden",
        }}
      >
        <Box
          sx={{
            width: "55%",
            height: "100%",
            borderRadius: 999,
            bgcolor: "#FFC700",
            animation: "shimmerBar 1.15s ease-in-out infinite",
          }}
        />
      </Box>
    </Box>
  );
}
