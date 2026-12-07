import { useState } from "react";
import {
  Box,
  Button,
  Card,
  CardContent,
  FormControl,
  Grid2,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  CloudUploadOutlined as UploadIcon,
  DeleteOutline as DeleteIcon,
} from "@mui/icons-material";
import type { AdBannerItem } from "./AdBannerCarousel.tsx";

async function compressImageToWebP(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const maxWidth = 1200;
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("Canvas unavailable"));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const webpData = canvas.toDataURL("image/webp", 0.8);
      URL.revokeObjectURL(url);
      resolve(webpData);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Invalid image"));
    };
    img.src = url;
  });
}

interface AdBannerManagerProps {
  ads: AdBannerItem[];
  onRefresh: () => Promise<void>;
  onFeedback: (severity: "success" | "error" | "info", text: string) => void;
}

/**
 * Shared WebP Ad Banner Manager used by both Admin and Operations Monitor dashboards.
 */
export function AdBannerManager({ ads, onRefresh, onFeedback }: AdBannerManagerProps) {
  const [adTitle, setAdTitle] = useState("");
  const [adLinkUrl, setAdLinkUrl] = useState("");
  const [adObjectPos, setAdObjectPos] = useState("center");
  const [adWebpData, setAdWebpData] = useState("");
  const [adSizeKb, setAdSizeKb] = useState(0);

  return (
    <Grid2 container spacing={3}>
      <Grid2 size={{ xs: 12, md: 5 }}>
        <Card sx={{ borderRadius: 2 }}>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="h6" fontWeight={700} gutterBottom>
              رفع إعلان جديد (ضغط WebP تلقائي)
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              تُضغط الصورة تلقائياً إلى صيغة WebP وتظهر في بنر الصفحة الرئيسية للزبون.
            </Typography>
            <Stack spacing={2}>
              <TextField
                fullWidth
                label="عنوان الإعلان"
                placeholder="مثال: خصم 20% على التوصيل السريع"
                value={adTitle}
                onChange={(e) => setAdTitle(e.target.value)}
              />
              <TextField
                fullWidth
                label="رابط عند النقر (اختياري)"
                placeholder="https://..."
                value={adLinkUrl}
                onChange={(e) => setAdLinkUrl(e.target.value)}
              />
              <FormControl fullWidth>
                <InputLabel>موضع الصورة (object-position)</InputLabel>
                <Select
                  label="موضع الصورة (object-position)"
                  value={adObjectPos}
                  onChange={(e) => setAdObjectPos(e.target.value)}
                >
                  <MenuItem value="center">المنتصف (center)</MenuItem>
                  <MenuItem value="top">الأعلى (top)</MenuItem>
                  <MenuItem value="bottom">الأسفل (bottom)</MenuItem>
                  <MenuItem value="left">اليسار (left)</MenuItem>
                  <MenuItem value="right">اليمين (right)</MenuItem>
                </Select>
              </FormControl>

              <Button
                component="label"
                variant="outlined"
                startIcon={<UploadIcon />}
                sx={{ py: 1.25 }}
              >
                اختيار صورة (تتحول تلقائياً إلى WebP)
                <input
                  type="file"
                  hidden
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    void compressImageToWebP(file)
                      .then((webp) => {
                        setAdWebpData(webp);
                        setAdSizeKb(Math.round((webp.length * 3) / 4 / 1024));
                      })
                      .catch(() => {
                        onFeedback("error", "تعذر معالجة الصورة");
                      });
                  }}
                />
              </Button>

              {adWebpData && (
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.75 }}>
                    معاينة WebP المضغوطة ({adSizeKb} KB):
                  </Typography>
                  <Box
                    component="img"
                    src={adWebpData}
                    alt="Preview"
                    sx={{
                      width: "100%",
                      height: 150,
                      borderRadius: "12px",
                      objectFit: "cover",
                      objectPosition: adObjectPos,
                      border: "1px solid #E2E8F0",
                    }}
                  />
                </Box>
              )}

              <Button
                variant="contained"
                color="primary"
                disabled={!adWebpData}
                onClick={() => {
                  void (async () => {
                    const res = await fetch("/api/admin/ads", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        title: adTitle,
                        imageData: adWebpData,
                        linkUrl: adLinkUrl || null,
                        objectPos: adObjectPos,
                      }),
                    });
                    const data = await res.json();
                    if (data.ok) {
                      setAdTitle("");
                      setAdLinkUrl("");
                      setAdWebpData("");
                      setAdSizeKb(0);
                      onFeedback("success", "تم نشر الإعلان بنجاح");
                      await onRefresh();
                    }
                  })();
                }}
              >
                نشر الإعلان
              </Button>
            </Stack>
          </CardContent>
        </Card>
      </Grid2>

      <Grid2 size={{ xs: 12, md: 7 }}>
        <Card sx={{ borderRadius: 2 }}>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="h6" fontWeight={700} gutterBottom>
              الإعلانات المنشورة ({ads.length})
            </Typography>
            <Stack spacing={2}>
              {ads.map((ad) => (
                <Box
                  key={ad.id}
                  sx={{
                    border: "1px solid #E2E8F0",
                    borderRadius: "12px",
                    p: 1.5,
                    display: "flex",
                    alignItems: "center",
                    gap: 2,
                  }}
                >
                  <Box
                    component="img"
                    src={ad.imageData}
                    alt={ad.title}
                    sx={{
                      width: 120,
                      height: 68,
                      borderRadius: "8px",
                      objectFit: "cover",
                      objectPosition: ad.objectPos || "center",
                      flexShrink: 0,
                    }}
                  />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography fontWeight={700} noWrap>
                      {ad.title}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block" noWrap>
                      {ad.linkUrl || "يفتح شاشة إرسال طرد"}
                    </Typography>
                  </Box>
                  <Button
                    size="small"
                    color="error"
                    startIcon={<DeleteIcon />}
                    onClick={() => {
                      void (async () => {
                        await fetch(`/api/admin/ads/${ad.id}`, { method: "DELETE" });
                        onFeedback("info", "تم حذف الإعلان");
                        await onRefresh();
                      })();
                    }}
                  >
                    حذف
                  </Button>
                </Box>
              ))}
              {ads.length === 0 && (
                <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 4 }}>
                  لا توجد إعلانات مرفوعة حالياً — يتم عرض شرائح بتكه الافتراضية.
                </Typography>
              )}
            </Stack>
          </CardContent>
        </Card>
      </Grid2>
    </Grid2>
  );
}
