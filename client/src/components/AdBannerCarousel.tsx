import { useEffect, useRef, useState } from "react";
import { Box, Chip, Stack, Typography } from "@mui/material";
import { Inventory2Outlined as ParcelIcon } from "@mui/icons-material";

export interface AdBannerItem {
  id: string;
  title: string;
  imageData: string;
  linkUrl?: string | null;
  objectPos?: string;
}

const DEFAULT_PROMO_SLIDES = [
  {
    id: "default_1",
    title: "كل اللي بدك إياه صار أقرب",
    subtitle: "من طلبك لحد بابك",
  },
  {
    id: "default_2",
    title: "توصيل سريع وآمن لجميع محافظات غزة",
    subtitle: "داخل المحافظة وبين المحافظات",
  },
];

interface AdBannerCarouselProps {
  onDefaultClick: () => void;
}

/**
 * Single-slide Ad Banner Carousel with swipe support, 5.5s auto-advance,
 * pagination dots, full-banner clickability, and WebP object-fit: cover support.
 */
export function AdBannerCarousel({ onDefaultClick }: AdBannerCarouselProps) {
  const [ads, setAds] = useState<AdBannerItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/ads");
        const data = await res.json();
        if (data.ok && Array.isArray(data.ads)) {
          setAds(data.ads);
        }
      } catch {
        // Fallback to default promo slides
      }
    })();
  }, []);

  const totalSlides = ads.length > 0 ? ads.length : DEFAULT_PROMO_SLIDES.length;

  useEffect(() => {
    if (activeIndex >= totalSlides) {
      setActiveIndex(0);
    }
  }, [activeIndex, totalSlides]);

  useEffect(() => {
    if (paused || totalSlides <= 1) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % totalSlides);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [paused, totalSlides]);

  function handleSwipeStart(clientX: number) {
    setPaused(true);
    touchStartX.current = clientX;
  }

  function handleSwipeEnd(clientX: number) {
    if (touchStartX.current !== null && totalSlides > 1) {
      const delta = clientX - touchStartX.current;
      if (Math.abs(delta) > 36) {
        if (delta > 0) {
          setActiveIndex((prev) => (prev + 1) % totalSlides);
        } else {
          setActiveIndex((prev) => (prev - 1 + totalSlides) % totalSlides);
        }
      }
    }
    touchStartX.current = null;
    setPaused(false);
  }

  function handleBannerClick(linkUrl?: string | null) {
    if (linkUrl && /^https?:\/\//i.test(linkUrl)) {
      window.open(linkUrl, "_blank", "noopener,noreferrer");
      return;
    }
    onDefaultClick();
  }

  const currentAd = ads.length > 0 ? ads[activeIndex] : null;
  const currentFallback = DEFAULT_PROMO_SLIDES[activeIndex % DEFAULT_PROMO_SLIDES.length];

  return (
    <Box>
      <Box
        role="region"
        aria-label="الإعلانات والعروض"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onTouchStart={(e) => handleSwipeStart(e.touches[0].clientX)}
        onTouchEnd={(e) => handleSwipeEnd(e.changedTouches[0].clientX)}
        onClick={() => handleBannerClick(currentAd?.linkUrl)}
        sx={{
          width: "100%",
          height: 162,
          borderRadius: "12px",
          overflow: "hidden",
          cursor: "pointer",
          position: "relative",
          bgcolor: "#1D41A1",
          border: "1px solid #E2E8F0",
          userSelect: "none",
        }}
      >
        {currentAd ? (
          <>
            <Box
              component="img"
              src={currentAd.imageData}
              alt={currentAd.title}
              sx={{
                width: "100%",
                height: "100%",
                display: "block",
                objectFit: "cover",
                objectPosition: currentAd.objectPos || "center",
              }}
            />
            {currentAd.title && (
              <Box
                sx={{
                  position: "absolute",
                  bottom: 10,
                  right: 12,
                  bgcolor: "rgba(15, 23, 42, 0.65)",
                  color: "#FFFFFF",
                  px: 1.5,
                  py: 0.4,
                  borderRadius: "8px",
                }}
              >
                <Typography variant="caption" fontWeight={700}>
                  {currentAd.title}
                </Typography>
              </Box>
            )}
          </>
        ) : (
          <Stack
            direction="row"
            justifyContent="space-between"
            alignItems="center"
            sx={{ height: "100%", px: 2.5, py: 2, color: "#FFFFFF" }}
          >
            <Box>
              <Box
                component="img"
                src="/batka-logo.png"
                alt="BATKA"
                sx={{ height: 32, mb: 0.75, display: "block" }}
              />
              <Typography variant="subtitle1" fontWeight={800} sx={{ lineHeight: 1.35 }}>
                {currentFallback.title}
              </Typography>
              <Chip
                label={currentFallback.subtitle}
                size="small"
                sx={{
                  mt: 1,
                  bgcolor: "#FFFFFF",
                  color: "#0F172A",
                  fontWeight: 700,
                  fontSize: "0.72rem",
                }}
              />
            </Box>
            <Box
              sx={{
                width: 56,
                height: 56,
                borderRadius: "50%",
                bgcolor: "rgba(255,255,255,0.14)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <ParcelIcon sx={{ fontSize: 28, color: "#FFC700" }} />
            </Box>
          </Stack>
        )}
      </Box>

      {/* Small Pagination Dots */}
      {totalSlides > 1 && (
        <Stack direction="row" justifyContent="center" alignItems="center" spacing={0.75} sx={{ mt: 1 }}>
          {Array.from({ length: totalSlides }).map((_, idx) => {
            const isActive = idx === activeIndex;
            return (
              <Box
                key={idx}
                component="button"
                type="button"
                aria-label={`إعلان ${idx + 1}`}
                onClick={() => setActiveIndex(idx)}
                sx={{
                  border: "none",
                  p: 0,
                  cursor: "pointer",
                  width: isActive ? 18 : 7,
                  height: 7,
                  borderRadius: 999,
                  bgcolor: isActive ? "primary.main" : "#CBD5E1",
                  transition: "width 0.2s ease, background-color 0.2s ease",
                }}
              />
            );
          })}
        </Stack>
      )}
    </Box>
  );
}
