import { Box } from "@mui/material";

/**
 * Premium 3D parcel delivery scene illustration for the bottom of the customer login screen.
 * Uses BATKA brand palette (#2146B3, #FFD000, #FFFFFF) with kraft cardboard tones,
 * city skyline, dotted delivery route, location pin, and soft blue flowing waves.
 */
export function DeliverySceneIllustration() {
  return (
    <Box
      sx={{
        width: "100%",
        pointerEvents: "none",
        lineHeight: 0,
        position: "relative",
        overflow: "hidden",
        mt: "auto",
      }}
      aria-hidden="true"
    >
      <Box sx={{ width: "100%", maxWidth: 460, mx: "auto" }}>
        <svg
          viewBox="0 0 430 190"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ width: "100%", height: "auto", maxHeight: "26vh", display: "block" }}
          preserveAspectRatio="xMidYMax meet"
        >
          <defs>
            <linearGradient id="skyFade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
              <stop offset="45%" stopColor="#EEF3FB" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#DCE7FA" stopOpacity="0.95" />
            </linearGradient>

            <linearGradient id="bldgLight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#E6EEF9" stopOpacity="0.1" />
              <stop offset="50%" stopColor="#DCE6F6" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#CFDDF3" stopOpacity="0.9" />
            </linearGradient>
            <linearGradient id="bldgMid" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#DCE6F6" stopOpacity="0.15" />
              <stop offset="55%" stopColor="#CEDBF0" stopOpacity="0.75" />
              <stop offset="100%" stopColor="#C1D2EC" stopOpacity="0.92" />
            </linearGradient>

            <linearGradient id="waveBack" x1="0" y1="0" x2="1" y2="0.4">
              <stop offset="0%" stopColor="#D8E5FA" stopOpacity="0.85" />
              <stop offset="55%" stopColor="#E8F0FC" stopOpacity="0.75" />
              <stop offset="100%" stopColor="#CFE0FA" stopOpacity="0.9" />
            </linearGradient>
            <linearGradient id="waveFront" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#E3ECFB" />
              <stop offset="50%" stopColor="#F3F7FE" />
              <stop offset="100%" stopColor="#DBE7FB" />
            </linearGradient>

            <linearGradient id="boxTop" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F7CF9A" />
              <stop offset="100%" stopColor="#EBB778" />
            </linearGradient>
            <linearGradient id="boxFront" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F2C083" />
              <stop offset="100%" stopColor="#E2A45E" />
            </linearGradient>
            <linearGradient id="boxSide" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#DA9952" />
              <stop offset="100%" stopColor="#C5823B" />
            </linearGradient>

            <radialGradient id="groundShadow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#1E3A8A" stopOpacity="0.22" />
              <stop offset="70%" stopColor="#1E3A8A" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0" />
            </radialGradient>

            <filter id="softShadow" x="-15%" y="-15%" width="130%" height="140%">
              <feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#1E3A8A" floodOpacity="0.14" />
            </filter>
          </defs>

          <rect x="0" y="0" width="430" height="190" fill="url(#skyFade)" />

          {/* Minimal City Skyline */}
          <g>
            <rect x="8" y="68" width="24" height="100" rx="3" fill="url(#bldgLight)" />
            <rect x="38" y="48" width="30" height="120" rx="3" fill="url(#bldgMid)" />
            <rect x="74" y="76" width="22" height="92" rx="3" fill="url(#bldgLight)" />
            <rect x="102" y="34" width="34" height="134" rx="4" fill="url(#bldgMid)" />
            <rect x="142" y="58" width="26" height="110" rx="3" fill="url(#bldgLight)" />
            <rect x="174" y="42" width="32" height="126" rx="4" fill="url(#bldgMid)" />
            <rect x="212" y="64" width="28" height="104" rx="3" fill="url(#bldgLight)" />
            <rect x="246" y="30" width="36" height="138" rx="4" fill="url(#bldgMid)" />
            <rect x="288" y="52" width="26" height="116" rx="3" fill="url(#bldgLight)" />
            <rect x="320" y="40" width="34" height="128" rx="4" fill="url(#bldgMid)" />
            <rect x="360" y="62" width="28" height="106" rx="3" fill="url(#bldgLight)" />
            <rect x="394" y="46" width="28" height="122" rx="3" fill="url(#bldgMid)" />
          </g>

          {/* Soft Blue Flowing Waves (Back) */}
          <path
            d="M0 142 C95 112, 190 156, 295 128 C355 112, 398 122, 430 132 L430 190 L0 190 Z"
            fill="url(#waveBack)"
          />

          {/* Dotted Delivery Route */}
          <path
            d="M104 128 C126 106, 152 104, 178 112 C230 126, 276 82, 316 94 C346 102, 344 134, 304 138"
            stroke="#2146B3"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeDasharray="4 6"
            opacity="0.58"
          />

          {/* Blue Location Pin */}
          <g filter="url(#softShadow)">
            <path
              d="M100 68 C87.85 68 78 77.85 78 90 C78 106.5 100 129 100 129 C100 129 122 106.5 122 90 C122 77.85 112.15 68 100 68 Z"
              fill="#2146B3"
            />
            <circle cx="100" cy="89" r="8" fill="#FFFFFF" />
            <circle cx="100" cy="89" r="3.2" fill="#FFD000" opacity="0.9" />
          </g>

          {/* Soft Blue Flowing Waves (Front) */}
          <path
            d="M0 156 C120 144, 240 166, 355 150 C388 145, 412 148, 430 154 L430 190 L0 190 Z"
            fill="url(#waveFront)"
          />

          {/* Subtle Corner Leaves */}
          <g opacity="0.48">
            <path d="M-4 190 C2 162, 18 148, 28 154 C36 160, 20 182, 6 190 Z" fill="#9BB6EA" />
            <path d="M12 190 C20 172, 38 164, 44 172 C48 178, 34 188, 20 190 Z" fill="#B5C9F0" />
            <path d="M434 190 C426 162, 410 148, 400 154 C392 160, 408 182, 422 190 Z" fill="#9BB6EA" />
            <path d="M418 190 C410 172, 392 164, 386 172 C382 178, 396 188, 410 190 Z" fill="#B5C9F0" />
          </g>

          {/* Ground Shadow */}
          <ellipse cx="222" cy="172" rx="98" ry="11" fill="url(#groundShadow)" />

          {/* Main Center 3D Parcel */}
          <g filter="url(#softShadow)">
            <polygon points="184,96 232,90 264,95 218,101" fill="url(#boxTop)" />
            <polygon points="184,96 238,100 238,170 184,167" fill="url(#boxFront)" />
            <polygon points="238,100 264,95 264,164 238,170" fill="url(#boxSide)" />
            <polygon points="207,93 219,92 246,96 234,98" fill="#2146B3" opacity="0.92" />
            <polygon points="207,98 217,98.5 217,111 207,110.5" fill="#2146B3" />
            <polygon points="243,111 258,108 258,123 243,126" fill="#FFFFFF" opacity="0.92" />
            <line x1="246" y1="115" x2="255" y2="113" stroke="#2146B3" strokeWidth="1.2" />
            <line x1="246" y1="119" x2="254" y2="117.5" stroke="#64748B" strokeWidth="1" />
            <line x1="246" y1="122.5" x2="256" y2="120.5" stroke="#64748B" strokeWidth="0.9" />
            <image
              href="/batka-logo-blue.png"
              x="191"
              y="115"
              width="40"
              height="28"
              preserveAspectRatio="xMidYMid meet"
            />
            <g transform="translate(216, 152)" stroke="#4A2E12" strokeWidth="0.9" fill="none" opacity="0.72">
              <rect x="0" y="0" width="8.5" height="9.5" rx="1" />
              <path d="M2.5 2.2 H6 L5.2 4.8 C5 5.4 3.5 5.4 3.3 4.8 Z" />
              <line x1="4.25" y1="5.2" x2="4.25" y2="7.5" />
              <line x1="2.8" y1="7.5" x2="5.7" y2="7.5" />
              <rect x="10.5" y="0" width="8.5" height="9.5" rx="1" />
              <path d="M13 6.8 V2.8 M13 2.8 L11.8 4 M13 2.8 L14.2 4" />
              <path d="M16.5 6.8 V2.8 M16.5 2.8 L15.3 4 M16.5 2.8 L17.7 4" />
            </g>
          </g>

          {/* Right Medium 3D Parcel */}
          <g filter="url(#softShadow)">
            <polygon points="256,122 288,118 308,122 276,126" fill="url(#boxTop)" />
            <polygon points="256,122 288,125 288,171 256,168" fill="url(#boxFront)" />
            <polygon points="288,125 308,122 308,167 288,171" fill="url(#boxSide)" />
            <polygon points="270,120.5 278,119.5 294,122 286,123" fill="#2146B3" opacity="0.92" />
            <polygon points="269,123 276,123.5 276,133 269,132.5" fill="#2146B3" />
            <polygon points="260,136 274,137 274,145 260,144" fill="#FFFFFF" opacity="0.9" />
            <line x1="262" y1="139" x2="271" y2="139.8" stroke="#2146B3" strokeWidth="1" />
            <line x1="262" y1="142" x2="269" y2="142.6" stroke="#64748B" strokeWidth="0.9" />
            <g transform="translate(274, 158)" stroke="#4A2E12" strokeWidth="0.8" fill="none" opacity="0.7">
              <rect x="0" y="0" width="9" height="7.5" rx="0.8" />
              <path d="M2.8 5.5 V2 M2.8 2 L1.8 3 M2.8 2 L3.8 3" />
              <path d="M6.2 5.5 V2 M6.2 2 L5.2 3 M6.2 2 L7.2 3" />
            </g>
          </g>

          {/* Left Small 3D Parcel */}
          <g filter="url(#softShadow)">
            <polygon points="145,134 176,130 192,133 161,137" fill="url(#boxTop)" />
            <polygon points="145,134 176,137 176,170 145,168" fill="url(#boxFront)" />
            <polygon points="176,137 192,133 192,166 176,170" fill="url(#boxSide)" />
            <polygon points="158,132.5 165,131.5 178,133.5 171,134.5" fill="#2146B3" opacity="0.92" />
            <polygon points="157,135 163,135.5 163,143 157,142.5" fill="#2146B3" />
            <polygon points="149,146 161,147 161,153 149,152" fill="#FFFFFF" opacity="0.9" />
            <rect x="150.5" y="148" width="4" height="2.2" fill="#FFD000" />
            <g transform="translate(163, 158)" stroke="#4A2E12" strokeWidth="0.8" fill="none" opacity="0.7">
              <rect x="0" y="0" width="9" height="7.5" rx="0.8" />
              <path d="M2.8 5.5 V2 M2.8 2 L1.8 3 M2.8 2 L3.8 3" />
              <path d="M6.2 5.5 V2 M6.2 2 L5.2 3 M6.2 2 L7.2 3" />
            </g>
          </g>
        </svg>
      </Box>
    </Box>
  );
}

