import type { SvgIconProps } from "@mui/material";
import { SvgIcon } from "@mui/material";

const lineSvgProps = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export function LineParcelIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path {...lineSvgProps} d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path {...lineSvgProps} d="m3.3 7 8.7 5 8.7-5" />
      <path {...lineSvgProps} d="M12 22V12" />
    </SvgIcon>
  );
}

export function LineOrdersIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path {...lineSvgProps} d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
      <path {...lineSvgProps} d="M8 7h8" />
      <path {...lineSvgProps} d="M8 11h8" />
      <path {...lineSvgProps} d="M8 15h5" />
    </SvgIcon>
  );
}

export function LineSupportIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path {...lineSvgProps} d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3" />
    </SvgIcon>
  );
}

export function LineHomeIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path {...lineSvgProps} d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path {...lineSvgProps} d="M15 21v-7a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v7" />
    </SvgIcon>
  );
}

export function LineMoreIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <rect {...lineSvgProps} width="7" height="7" x="3" y="3" rx="1.5" />
      <rect {...lineSvgProps} width="7" height="7" x="14" y="3" rx="1.5" />
      <rect {...lineSvgProps} width="7" height="7" x="14" y="14" rx="1.5" />
      <rect {...lineSvgProps} width="7" height="7" x="3" y="14" rx="1.5" />
    </SvgIcon>
  );
}

export function LineBellIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path {...lineSvgProps} d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path {...lineSvgProps} d="M13.73 21a2 2 0 0 1-3.46 0" />
    </SvgIcon>
  );
}

export function LineLocationIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path {...lineSvgProps} d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle {...lineSvgProps} cx="12" cy="10" r="3" />
    </SvgIcon>
  );
}

export function LineSearchIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <circle {...lineSvgProps} cx="11" cy="11" r="8" />
      <path {...lineSvgProps} d="m21 21-4.3-4.3" />
    </SvgIcon>
  );
}
