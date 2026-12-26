import { Box, ButtonBase } from "@mui/material";

/** A compact choice between a few options; one is always selected. Lays out the same in right-to-left pages. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return (
    <Box
      role="group"
      sx={{
        display: "inline-flex",
        flexWrap: "nowrap",
        border: "1px solid #CBD5E1",
        borderRadius: 2,
        overflow: "hidden",
        bgcolor: "#FFFFFF",
        flexShrink: 0,
      }}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <ButtonBase
            key={option.value}
            onClick={() => onChange(option.value)}
            aria-pressed={selected}
            sx={{
              px: 1.75,
              py: 0.75,
              fontSize: 13,
              fontWeight: selected ? 800 : 600,
              whiteSpace: "nowrap",
              color: selected ? "#FFFFFF" : "text.primary",
              bgcolor: selected ? "primary.main" : "transparent",
              borderInlineStart: index === 0 ? "none" : "1px solid #CBD5E1",
              fontFamily: "inherit",
              "&:hover": { bgcolor: selected ? "primary.dark" : "action.hover" },
            }}
          >
            {option.label}
          </ButtonBase>
        );
      })}
    </Box>
  );
}
