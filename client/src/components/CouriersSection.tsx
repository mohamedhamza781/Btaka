import { useCallback, useEffect, useState } from "react";
import {
  Alert, Avatar, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  Rating, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField,
  ToggleButton, ToggleButtonGroup, Typography,
} from "@mui/material";
import { useLiveRefresh } from "../hooks/useLiveRefresh.ts";
import { mergeCourierLive, useCourierLive } from "../hooks/useCourierLive.ts";
import { CourierRequestsPanel } from "./CourierRequestsPanel.tsx";
import { CourierReportPanel } from "./CourierReportPanel.tsx";

type Period = "day" | "month" | "year";

interface CourierRow {
  courierId: string;
  name: string;
  phone: string;
  zone: string;
  vehicleType: string;
  vehicleName?: string;
  avatarUrl?: string | null;
  isActive: boolean;
  isAvailable: boolean;
  shiftStart: string;
  shiftEnd: string;
  activeTaskCount: number;
  delivered: number;
  failed: number;
  earned: number;
  rating: number | null;
  ratingCount: number;
  serviceRating: number | null;
  comments: Array<{ stars: number | null; text: string }>;
  /** Everything the courier ever did; null without a database. */
  overall?: {
    rating: number | null; ratingCount: number; serviceRating: number | null;
    delivered: number; failed: number; complaints: number;
  } | null;
}

interface CourierProfile {
  courier: { courierId: string; name: string; phone: string; zone: string; avatarUrl?: string | null; vehicleName: string; isActive: boolean };
  lifetime: NonNullable<CourierRow["overall"]>;
  ratings: Array<{ trackingNumber: string; courierStars: number | null; serviceStars: number | null; comment: string; at: string }>;
  complaints: Array<{ trackingNumber: string; customer: string; message: string; status: string; at: string }>;
}

const COMPLAINT_STATUS: Record<string, string> = {
  NEW: "جديدة", IN_PROGRESS: "قيد المعالجة", AWAITING_CUSTOMER: "بانتظار الزبون", CLOSED: "مغلقة",
};

const VEHICLES: Record<string, string> = { BICYCLE: "دراجة", CAR: "سيارة", VAN: "فان", PICKUP_TRUCK: "بيك أب" };

/** Everything about couriers: results per period, ratings and their requests (Story 29). */
export function CouriersSection({ balances = [] }: {
  balances?: Array<{ courierId: string; balanceDue?: number }>;
}) {
  const [period, setPeriod] = useState<Period>("day");
  const [date, setDate] = useState(() => new Date().toLocaleDateString("en-CA"));
  const [rows, setRows] = useState<CourierRow[]>([]);
  const [error, setError] = useState("");
  const [commentsOf, setCommentsOf] = useState<CourierRow | null>(null);
  const [profile, setProfile] = useState<CourierProfile | null>(null);
  const [profileError, setProfileError] = useState("");

  async function openProfile(id: string) {
    setProfile(null);
    setProfileError("");
    try {
      const data = await (await fetch(`/api/admin/couriers/${encodeURIComponent(id)}/profile`)).json();
      if (data.ok) setProfile(data);
      else setProfileError(data.messageAr ?? "تعذر تحميل ملف المندوب");
    } catch {
      setProfileError("تعذر الاتصال بالخادم");
    }
  }
  const [vehicleOf, setVehicleOf] = useState<CourierRow | null>(null);
  const [vehicleText, setVehicleText] = useState("");

  async function saveVehicle() {
    if (!vehicleOf) return;
    const res = await fetch(`/api/admin/couriers/${vehicleOf.courierId}/vehicle-name`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vehicleName: vehicleText.trim() }),
    });
    const data = await res.json();
    if (data.ok) {
      setVehicleOf(null);
      setError("");
      await load();
    } else setError(data.messageAr ?? "تعذر حفظ اسم المركبة");
  }

  const load = useCallback(async () => {
    try {
      const data = await (await fetch(`/api/admin/courier-performance?period=${period}&date=${date}`)).json();
      if (data.ok) {
        setRows(data.couriers);
        setError("");
      } else setError("تعذر تحميل بيانات المناديب");
    } catch {
      setError("تعذر الاتصال بالخادم");
    }
  }, [period, date]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefresh(() => void load());
  useCourierLive((live) => setRows((prev) => mergeCourierLive(prev, live)));

  const topRated = rows.find((r) => r.rating !== null);
  const busiest = [...rows].sort((a, b) => b.delivered - a.delivered).find((r) => r.delivered > 0);
  const total = rows.reduce((sum, r) => sum + r.delivered, 0);
  const balanceOf = (id: string) => balances.find((b) => b.courierId === id)?.balanceDue;

  return (
    <Stack spacing={3}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems={{ sm: "center" }}>
        <ToggleButtonGroup size="small" exclusive value={period} onChange={(_, v: Period | null) => v && setPeriod(v)}>
          <ToggleButton value="day">يومي</ToggleButton>
          <ToggleButton value="month">شهري</ToggleButton>
          <ToggleButton value="year">سنوي</ToggleButton>
        </ToggleButtonGroup>
        {period === "year" ? (
          <TextField size="small" type="number" label="السنة" value={date.slice(0, 4)} sx={{ width: 120 }}
            onChange={(e) => /^20\d\d$/.test(e.target.value) && setDate(`${e.target.value}-01-01`)} />
        ) : (
          <TextField size="small" type={period === "day" ? "date" : "month"} label={period === "day" ? "اليوم" : "الشهر"}
            InputLabelProps={{ shrink: true }} value={period === "day" ? date : date.slice(0, 7)}
            onChange={(e) => e.target.value && setDate(period === "day" ? e.target.value : `${e.target.value}-01`)} />
        )}
      </Stack>

      {error && <Alert severity="error">{error}</Alert>}

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(3, 1fr)" }, gap: 2 }}>
        {[
          ["الأعلى تقييماً", topRated?.name, topRated ? `${topRated.rating} من 5 (${topRated.ratingCount} تقييم)` : "لا تقييمات بعد"],
          ["الأكثر توصيلاً", busiest?.name, busiest ? `${busiest.delivered} طرد` : "لا توصيلات بعد"],
          ["مجموع التوصيلات", String(total), "في الفترة المختارة"],
        ].map(([title, value, note]) => (
          <Card key={title} sx={{ borderRadius: 2 }}>
            <CardContent>
              <Typography variant="caption" color="text.secondary">{title}</Typography>
              <Typography variant="h6" fontWeight={800}>{value ?? "—"}</Typography>
              <Typography variant="caption" color="text.secondary">{note}</Typography>
            </CardContent>
          </Card>
        ))}
      </Box>

      <Card sx={{ borderRadius: 2 }}>
        <CardContent sx={{ p: 2.5 }}>
          <Typography variant="h6" fontWeight={700} gutterBottom>أداء المناديب (مرتبين حسب التقييم)</Typography>
          <TableContainer>
            <Table size="small" sx={{ minWidth: 760 }}>
              <TableHead>
                <TableRow>
                  {["#", "المندوب", "الحالة", "التقييم الإجمالي", "تم التسليم", "تعذر", "طرود معه الآن", "أجرته (₪)", "مستحق له (₪)"].map((h) => (
                    <TableCell key={h}>{h}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {[...rows]
                  .sort((a, b) => (b.overall?.rating ?? b.rating ?? 0) - (a.overall?.rating ?? a.rating ?? 0))
                  .map((r, index) => (
                  <TableRow key={r.courierId} hover>
                    <TableCell>{index + 1}</TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={1.25} alignItems="center">
                        <Avatar src={r.avatarUrl || undefined} alt={r.name} sx={{ width: 40, height: 40 }}>
                          {r.name.slice(0, 1)}
                        </Avatar>
                        <Box>
                      <Typography variant="body2" fontWeight={700}>{r.name}</Typography>
                      <Typography variant="caption" color="text.secondary" display="block">
                        {r.phone} · {r.zone} · {VEHICLES[r.vehicleType] ?? r.vehicleType}
                      </Typography>
                      <Typography variant="caption" color="primary" display="block" fontWeight={700}>
                        المركبة: {r.vehicleName || "لم تُحدَّد"}{" "}
                        <Button size="small" sx={{ minWidth: 0, p: 0, fontSize: "0.7rem" }}
                          onClick={() => { setVehicleOf(r); setVehicleText(r.vehicleName ?? ""); }}>
                          تعديل
                        </Button>
                      </Typography>
                        </Box>
                      </Stack>
                      <Typography variant="caption" color="text.secondary">دوام {r.shiftStart} – {r.shiftEnd}</Typography>
                    </TableCell>
                    <TableCell>
                      <Chip size="small"
                        label={!r.isActive ? "موقوف" : !r.isAvailable ? "غير متاح" : r.activeTaskCount > 0 ? "مشغول" : "متاح"}
                        color={!r.isActive ? "error" : !r.isAvailable ? "default" : r.activeTaskCount > 0 ? "warning" : "success"} />
                    </TableCell>
                    <TableCell>
                      {(() => {
                        // Overall: every delivery the courier ever made (falls back to the chosen period without a database).
                        const stars = r.overall ? r.overall.rating : r.rating;
                        const count = r.overall ? r.overall.ratingCount : r.ratingCount;
                        const service = r.overall ? r.overall.serviceRating : r.serviceRating;
                        return stars === null ? "—" : (
                          <>
                            <Rating size="small" readOnly precision={0.5} value={stars} />
                            <Typography variant="caption" display="block">
                              {stars} ({count}){service ? ` · الخدمة ${service}` : ""}
                            </Typography>
                          </>
                        );
                      })()}
                      <Button size="small" onClick={() => void openProfile(r.courierId)}>الملف الشامل</Button>
                      {r.comments.length > 0 && (
                        <Button size="small" onClick={() => setCommentsOf(r)}>الملاحظات ({r.comments.length})</Button>
                      )}
                    </TableCell>
                    <TableCell>{r.delivered}</TableCell>
                    <TableCell>{r.failed}</TableCell>
                    <TableCell>{r.activeTaskCount}</TableCell>
                    <TableCell>{r.earned}</TableCell>
                    <TableCell>{balanceOf(r.courierId) ?? "—"}</TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={9} align="center">لا يوجد مناديب.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      <CourierReportPanel />

      <CourierRequestsPanel />

      <Dialog open={Boolean(vehicleOf)} onClose={() => setVehicleOf(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>مركبة المندوب — {vehicleOf?.name}</DialogTitle>
        <DialogContent>
          <TextField fullWidth autoFocus size="small" sx={{ mt: 1 }} label="اسم المركبة (مثال: كيا بيكانتو 2018)"
            value={vehicleText} onChange={(e) => setVehicleText(e.target.value)} slotProps={{ htmlInput: { maxLength: 80 } }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setVehicleOf(null)}>إلغاء</Button>
          <Button variant="contained" onClick={() => void saveVehicle()}>حفظ</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(profile) || Boolean(profileError)} onClose={() => { setProfile(null); setProfileError(""); }} fullWidth maxWidth="sm">
        <DialogTitle fontWeight={800}>ملف المندوب{profile ? ` — ${profile.courier.name}` : ""}</DialogTitle>
        <DialogContent>
          {profileError && <Alert severity="error">{profileError}</Alert>}
          {profile && (
            <Stack spacing={2}>
              <Stack direction="row" spacing={1.5} alignItems="center">
                <Avatar src={profile.courier.avatarUrl || undefined} sx={{ width: 56, height: 56 }}>{profile.courier.name.slice(0, 1)}</Avatar>
                <Box>
                  <Typography fontWeight={800}>{profile.courier.name}</Typography>
                  <Typography variant="body2" color="text.secondary" dir="ltr" sx={{ textAlign: "right" }}>{profile.courier.phone}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {profile.courier.zone} · {profile.courier.vehicleName || "المركبة غير محددة"}
                  </Typography>
                </Box>
              </Stack>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <Chip label={`تم التسليم: ${profile.lifetime.delivered}`} color="success" />
                <Chip label={`تعذر: ${profile.lifetime.failed}`} color={profile.lifetime.failed ? "warning" : "default"} />
                <Chip label={`شكاوى عليه: ${profile.lifetime.complaints}`} color={profile.lifetime.complaints ? "error" : "default"} />
              </Stack>
              <Stack direction="row" spacing={1} alignItems="center">
                <Typography variant="body2" fontWeight={700}>التقييم الإجمالي:</Typography>
                {profile.lifetime.rating === null ? (
                  <Typography variant="caption" color="text.secondary">لا توجد تقييمات بعد</Typography>
                ) : (
                  <>
                    <Rating size="small" readOnly precision={0.5} value={profile.lifetime.rating} />
                    <Typography variant="caption">
                      {profile.lifetime.rating} ({profile.lifetime.ratingCount} تقييم)
                      {profile.lifetime.serviceRating ? ` · الخدمة ${profile.lifetime.serviceRating}` : ""}
                    </Typography>
                  </>
                )}
              </Stack>
              <Box>
                <Typography fontWeight={800} sx={{ mb: 0.5 }}>الشكاوى عليه ({profile.complaints.length})</Typography>
                {profile.complaints.length === 0 && <Typography variant="body2" color="text.secondary">لا توجد شكاوى.</Typography>}
                {profile.complaints.map((x, i) => (
                  <Box key={i} sx={{ p: 1, mb: 0.75, borderRadius: 1.5, bgcolor: "#FEF2F2", border: "1px solid #FECACA" }}>
                    <Typography variant="caption" color="text.secondary">
                      {x.trackingNumber} · {x.customer} · {COMPLAINT_STATUS[x.status] ?? x.status} · {new Date(x.at).toLocaleDateString("ar-EG")}
                    </Typography>
                    <Typography variant="body2">{x.message}</Typography>
                  </Box>
                ))}
              </Box>
              <Box>
                <Typography fontWeight={800} sx={{ mb: 0.5 }}>تقييمات الزبائن ({profile.ratings.length})</Typography>
                {profile.ratings.length === 0 && <Typography variant="body2" color="text.secondary">لا توجد تقييمات.</Typography>}
                {profile.ratings.map((x, i) => (
                  <Box key={i} sx={{ p: 1, mb: 0.75, borderRadius: 1.5, bgcolor: "action.hover" }}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      {x.courierStars ? <Rating size="small" readOnly value={x.courierStars} /> : null}
                      <Typography variant="caption" color="text.secondary">
                        {x.trackingNumber} · {new Date(x.at).toLocaleDateString("ar-EG")}
                      </Typography>
                    </Stack>
                    {x.comment && <Typography variant="body2">{x.comment}</Typography>}
                  </Box>
                ))}
              </Box>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => { setProfile(null); setProfileError(""); }}>إغلاق</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(commentsOf)} onClose={() => setCommentsOf(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>ملاحظات الزبائن — {commentsOf?.name}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.25}>
            {commentsOf?.comments.map((c, i) => (
              <Box key={i}>
                {c.stars && <Rating size="small" readOnly value={c.stars} />}
                <Typography variant="body2">{c.text}</Typography>
              </Box>
            ))}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCommentsOf(null)}>إغلاق</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
