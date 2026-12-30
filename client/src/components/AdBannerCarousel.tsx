import { useCallback, useEffect, useRef, useState } from "react";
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
 * Peek carousel: the current ad sits in the middle and the edges of the previous and next ones
 * show beside it, so it is clear there is more to swipe to. It scrolls natively with snap points
 * (so swiping works in both text directions), advances every 5.5 s while it is on screen, and a
 * tap opens the ad's link or the default action.
 */
export function AdBannerCarousel({ onDefaultClick }: AdBannerCarouselProps) {
  const [ads, setAds] = useState<AdBannerItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(true);
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const trackRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const frameRef = useRef<number | null>(null);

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

  const scrollToSlide = useCallback((index: number) => {
    // Centers the slide inside the track only; the page itself is never scrolled.
    const track = trackRef.current;
    const slide = slideRefs.current[index];
    if (!track || !slide) return;
    const trackBox = track.getBoundingClientRect();
    const slideBox = slide.getBoundingClientRect();
    const delta = slideBox.left + slideBox.width / 2 - (trackBox.left + trackBox.width / 2);
    track.scrollBy({ left: delta, behavior: "smooth" });
  }, []);

  // Whichever slide is closest to the middle of the track is the active one.
  const syncActiveFromScroll = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const trackBox = track.getBoundingClientRect();
    const center = trackBox.left + trackBox.width / 2;
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    slideRefs.current.forEach((slide, index) => {
      if (!slide) return;
      const box = slide.getBoundingClientRect();
      const distance = Math.abs(box.left + box.width / 2 - center);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });
    setActiveIndex(best);
  }, []);

  function handleScroll() {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(syncActiveFromScroll);
  }

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  // Only advance while the banner is actually on screen.
  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.4 });
    observer.observe(track);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (paused || !visible || totalSlides <= 1) return;
    const timer = window.setTimeout(() => {
      scrollToSlide((activeIndex + 1) % totalSlides);
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [paused, visible, totalSlides, activeIndex, scrollToSlide]);

  function handleBannerClick(linkUrl?: string | null) {
    if (linkUrl && /^https?:\/\//i.test(linkUrl)) {
      window.open(linkUrl, "_blank", "noopener,noreferrer");
      return;
    }
    onDefaultClick();
  }

  const slideSx = (index: number) => ({
    position: "relative" as const,
    flex: "0 0 84%",
    aspectRatio: "16 / 8",
    minHeight: 130,
    borderRadius: "16px",
    overflow: "hidden",
    cursor: "pointer",
    scrollSnapAlign: "center",
    bgcolor: "#1D41A1",
    border: "1px solid #E2E8F0",
    opacity: index === activeIndex ? 1 : 0.6,
    transform: index === activeIndex ? "scale(1)" : "scale(0.96)",
    transition: "opacity 0.3s ease, transform 0.3s ease",
    boxShadow: index === activeIndex ? "0 6px 16px rgba(15, 23, 42, 0.14)" : "none",
  });

  return (
    <Box>
      <Box
        ref={trackRef}
        role="region"
        aria-label="الإعلانات والعروض"
        aria-roledescription="carousel"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onTouchStart={() => setPaused(true)}
        onTouchEnd={() => setPaused(false)}
        onScroll={handleScroll}
        sx={{
          display: "flex",
          gap: 1.25,
          overflowX: "auto",
          overflowY: "hidden",
          scrollSnapType: "x mandatory",
          overscrollBehaviorX: "contain",
          WebkitOverflowScrolling: "touch",
          px: "8%",
          py: 0.75,
          scrollbarWidth: "none",
          "&::-webkit-scrollbar": { display: "none" },
          userSelect: "none",
        }}
      >
        {ads.length > 0
          ? ads.map((ad, index) => (
              <Box
                key={ad.id}
                ref={(el: HTMLDivElement | null) => {
                  slideRefs.current[index] = el;
                }}
                role="group"
                aria-label={`إعلان ${index + 1} من ${totalSlides}`}
                onClick={() => handleBannerClick(ad.linkUrl)}
                sx={slideSx(index)}
              >
                {ad.imageData && !failed[ad.id] ? (
                  <>
                    {!loaded[ad.id] && (
                      <Box
                        sx={{
                          position: "absolute",
                          inset: 0,
                          background: "linear-gradient(90deg, #E2E8F0, #F1F5F9, #E2E8F0)",
                        }}
                      />
                    )}
                    <Box
                      component="img"
                      src={ad.imageData}
                      alt={ad.title}
                      loading={index === 0 ? "eager" : "lazy"}
                      draggable={false}
                      onLoad={() => setLoaded((prev) => ({ ...prev, [ad.id]: true }))}
                      onError={() => setFailed((prev) => ({ ...prev, [ad.id]: true }))}
                      sx={{
                        width: "100%",
                        height: "100%",
                        display: "block",
                        objectFit: "cover",
                        objectPosition: ad.objectPos || "center",
                      }}
                    />
                  </>
                ) : (
                  // No image, or it failed to load: show the branded card with the ad title instead of a blank slide.
                  <Stack alignItems="center" justifyContent="center" spacing={1} sx={{ height: "100%", px: 2.5, color: "#FFFFFF", textAlign: "center" }}>
                    <Box component="img" src="/batka-logo.png" alt="BATKA" sx={{ height: 28, display: "block" }} />
                    {ad.title && (
                      <Typography variant="subtitle1" fontWeight={800} sx={{ lineHeight: 1.35 }}>
                        {ad.title}
                      </Typography>
                    )}
                  </Stack>
                )}
                {ad.title && ad.imageData && !failed[ad.id] && (
                  <Box
                    sx={{
                      position: "absolute",
                      insetInline: 0,
                      bottom: 0,
                      px: 1.75,
                      pt: 3.5,
                      pb: 1.25,
                      background: "linear-gradient(to top, rgba(15, 23, 42, 0.75), rgba(15, 23, 42, 0))",
                      color: "#FFFFFF",
                    }}
                  >
                    <Typography variant="body2" fontWeight={700} noWrap>
                      {ad.title}
                    </Typography>
                  </Box>
                )}
              </Box>
            ))
          : DEFAULT_PROMO_SLIDES.map((slide, index) => (
              <Box
                key={slide.id}
                ref={(el: HTMLDivElement | null) => {
                  slideRefs.current[index] = el;
                }}
                role="group"
                aria-label={`عرض ${index + 1} من ${totalSlides}`}
                onClick={onDefaultClick}
                sx={slideSx(index)}
              >
                <Stack
                  direction="row"
                  justifyContent="space-between"
                  alignItems="center"
                  sx={{ height: "100%", px: 2.5, py: 2, color: "#FFFFFF" }}
                >
                  <Box>
                    <Box component="img" src="/batka-logo.png" alt="BATKA" sx={{ height: 28, mb: 0.75, display: "block" }} />
                    <Typography variant="subtitle1" fontWeight={800} sx={{ lineHeight: 1.35 }}>
                      {slide.title}
                    </Typography>
                    <Chip
                      label={slide.subtitle}
                      size="small"
                      sx={{ mt: 1, bgcolor: "#FFFFFF", color: "#0F172A", fontWeight: 700, fontSize: "0.72rem" }}
                    />
                  </Box>
                  <Box
                    sx={{
                      width: 52,
                      height: 52,
                      borderRadius: "50%",
                      bgcolor: "rgba(255,255,255,0.14)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <ParcelIcon sx={{ fontSize: 26, color: "#FFC700" }} />
                  </Box>
                </Stack>
              </Box>
            ))}
      </Box>

      {totalSlides > 1 && (
        <Stack direction="row" justifyContent="center" alignItems="center" spacing={0.75} sx={{ mt: 0.5 }}>
          {Array.from({ length: totalSlides }).map((_, idx) => {
            const isActive = idx === activeIndex;
            return (
              <Box
                key={idx}
                component="button"
                type="button"
                aria-label={`إعلان ${idx + 1}`}
                onClick={() => scrollToSlide(idx)}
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
