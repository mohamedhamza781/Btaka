import { Box } from "@mui/material";

interface BatkaLogoProps {
  height?: number;
}

/**
 * Official transparent PNG Batka (بتكه) logo.
 */
export function BatkaLogo({ height = 44 }: BatkaLogoProps) {
  return (
    <Box
      component="img"
      src="/batka-logo.png"
      alt="BATKA"
      sx={{
        height,
        width: "auto",
        display: "block",
        userSelect: "none",
      }}
    />
  );
}
