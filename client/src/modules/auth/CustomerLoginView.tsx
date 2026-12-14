import { useState, type FormEvent } from "react";
import {
  Box,
  Button,
  CircularProgress,
  Container,
  Divider,
  IconButton,
  InputAdornment,
  InputBase,
  MenuItem,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import {
  LocationOnOutlined as LocationIcon,
  LockOutlined as LockIcon,
  PersonOutline as PersonIcon,
  PhoneAndroidOutlined as MobileIcon,
  ShieldOutlined as ShieldIcon,
  VisibilityOffOutlined as EyeOffIcon,
  VisibilityOutlined as EyeIcon,
  WavingHandOutlined as WavingHandIcon,
} from "@mui/icons-material";
import { InstallAppPrompt } from "../../components/InstallAppPrompt.tsx";
import { DeliverySceneIllustration } from "../../components/DeliverySceneIllustration.tsx";

export interface CustomerSession {
  customerId: string;
  phone: string;
  name: string | null;
  address?: {
    governorate: string;
    city: string;
    area: string;
    details: string;
  } | null;
}

interface CustomerLoginViewProps {
  onSuccess: (customer: CustomerSession) => void;
  onGuest: () => void;
}

type AuthStep =
  | "phone"
  | "password"
  | "otp"
  | "reset_password"
  | "complete_profile";

type OtpPurpose = "register" | "login" | "reset";

const GOVERNORATES = [
  { value: "GAZA", label: "غزة" },
  { value: "NORTH_GAZA", label: "شمال غزة" },
  { value: "MIDDLE_AREA", label: "الوسطى" },
  { value: "KHAN_YUNIS", label: "خان يونس" },
  { value: "RAFAH", label: "رفح" },
] as const;

/**
 * Customer Authentication screen preserving the exact minimalist white + BATKA blue layout:
 * - Returning customer: Phone -> Password -> Direct Login (with Forgot Password & Login via OTP).
 * - First-time customer: Phone -> SMS OTP -> Verify -> Complete Profile -> Enter App.
 */
export function CustomerLoginView({ onSuccess, onGuest }: CustomerLoginViewProps) {
  const [step, setStep] = useState<AuthStep>("phone");
  const [otpPurpose, setOtpPurpose] = useState<OtpPurpose>("register");

  const [phone, setPhone] = useState("");
  const [normalizedPhone, setNormalizedPhone] = useState("");
  const [phoneError, setPhoneError] = useState("");

  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");

  const [otp, setOtp] = useState("");
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [otpError, setOtpError] = useState("");
  const [resetToken, setResetToken] = useState("");

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetError, setResetError] = useState("");

  const [fullName, setFullName] = useState("");
  const [profilePassword, setProfilePassword] = useState("");
  const [governorate, setGovernorate] = useState<string>("GAZA");
  const [area, setArea] = useState("");
  const [addressDetails, setAddressDetails] = useState("");
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(false);

  const rawDigits = phone.replace(/\D/g, "");
  const isPhoneValid = /^0?5\d{8}$/.test(rawDigits);

  async function requestOtp(targetPhone: string, purpose: OtpPurpose) {
    const res = await fetch("/api/auth/customer/send-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: targetPhone, purpose }),
    });
    const data = await res.json();
    if (!data.ok) {
      return { ok: false as const, messageAr: data.messageAr ?? "تعذر إرسال الرمز" };
    }
    setDevOtpHint(data.devOtp ? String(data.devOtp) : null);
    setOtp("");
    setOtpError("");
    setOtpPurpose(purpose);
    setStep("otp");
    return { ok: true as const };
  }

  async function handlePhoneSubmit(e: FormEvent) {
    e.preventDefault();
    setPhoneError("");
    if (!isPhoneValid) {
      setPhoneError("أدخل رقم الجوال الصحيح للمتابعة مبدوءاً بـ 05");
      return;
    }

    setLoading(true);
    try {
      const checkRes = await fetch("/api/auth/customer/check-phone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: rawDigits }),
      });
      const checkData = await checkRes.json();
      if (!checkData.ok) {
        setPhoneError(checkData.messageAr ?? "أدخل رقم الجوال الصحيح للمتابعة مبدوءاً بـ 05");
        return;
      }

      const canonicalPhone = String(checkData.phone);
      setNormalizedPhone(canonicalPhone);

      if (checkData.registered && checkData.hasPassword) {
        setPassword("");
        setPasswordError("");
        setStep("password");
        return;
      }

      const otpResult = await requestOtp(canonicalPhone, "register");
      if (!otpResult.ok) {
        setPhoneError(otpResult.messageAr);
      }
    } catch {
      setPhoneError("تعذر الاتصال بالخادم، حاول مرة أخرى");
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordLogin(e: FormEvent) {
    e.preventDefault();
    setPasswordError("");
    if (!password.trim()) {
      setPasswordError("يرجى إدخال كلمة المرور");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/customer/login-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: normalizedPhone, password }),
      });
      const data = await res.json();
      if (!data.ok || !data.customer) {
        setPasswordError(data.messageAr ?? "كلمة المرور غير صحيحة");
        return;
      }
      onSuccess(data.customer);
    } catch {
      setPasswordError("تعذر الاتصال بالخادم، حاول مرة أخرى");
    } finally {
      setLoading(false);
    }
  }

  async function handleSwitchToOtp(purpose: OtpPurpose) {
    setPasswordError("");
    setLoading(true);
    try {
      const otpResult = await requestOtp(normalizedPhone, purpose);
      if (!otpResult.ok) {
        setPasswordError(otpResult.messageAr);
      }
    } catch {
      setPasswordError("تعذر الاتصال بالخادم، حاول مرة أخرى");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setOtpError("");
    if (otp.trim().length < 4) {
      setOtpError("يرجى إدخال رمز التحقق المكوّن من 4 أرقام");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/customer/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: normalizedPhone, otp: otp.trim() }),
      });
      const data = await res.json();
      if (!data.ok) {
        setOtpError(data.messageAr ?? "رمز التحقق غير صحيح");
        return;
      }

      if (otpPurpose === "reset") {
        setResetToken(String(data.resetToken ?? ""));
        setNewPassword("");
        setConfirmPassword("");
        setResetError("");
        setStep("reset_password");
        return;
      }

      if (otpPurpose === "login" && data.profileComplete && data.customer) {
        onSuccess(data.customer);
        return;
      }

      setResetToken(String(data.resetToken ?? ""));
      setProfileErrors({});
      setStep("complete_profile");
    } catch {
      setOtpError("تعذر الاتصال بالخادم، حاول مرة أخرى");
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    setResetError("");
    if (newPassword.length < 6) {
      setResetError("كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل");
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError("كلمتا المرور غير متطابقتين");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/customer/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: normalizedPhone,
          resetToken,
          newPassword,
        }),
      });
      const data = await res.json();
      if (!data.ok || !data.customer) {
        setResetError(data.messageAr ?? "تعذر إعادة تعيين كلمة المرور");
        return;
      }
      onSuccess(data.customer);
    } catch {
      setResetError("تعذر الاتصال بالخادم، حاول مرة أخرى");
    } finally {
      setLoading(false);
    }
  }

  async function handleCompleteProfile(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (fullName.trim().length < 2) errs.name = "يرجى إدخال الاسم الكامل";
    if (profilePassword.length < 6) {
      errs.password = "كلمة المرور يجب أن تكون 6 أحرف على الأقل";
    }
    if (area.trim().length < 2) errs.area = "يرجى إدخال المنطقة أو الحي";
    if (addressDetails.trim().length < 3) {
      errs.details = "يرجى إدخال العنوان التفصيلي";
    }
    setProfileErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setLoading(true);
    try {
      const res = await fetch("/api/auth/customer/complete-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: normalizedPhone,
          resetToken,
          name: fullName.trim(),
          password: profilePassword,
          governorate,
          area: area.trim(),
          details: addressDetails.trim(),
        }),
      });
      const data = await res.json();
      if (!data.ok || !data.customer) {
        const field = String(data.field ?? "general");
        setProfileErrors({ [field]: data.messageAr ?? "تعذر حفظ الملف الشخصي" });
        return;
      }
      onSuccess(data.customer);
    } catch {
      setProfileErrors({ general: "تعذر الاتصال بالخادم، حاول مرة أخرى" });
    } finally {
      setLoading(false);
    }
  }

  function renderSubtitle() {
    if (step === "password") {
      return "أدخل كلمة المرور لحسابك للمتابعة";
    }
    if (step === "otp") {
      if (otpPurpose === "reset") {
        return `أدخل رمز التحقق المرسل عبر SMS لإعادة تعيين كلمة المرور (${normalizedPhone})`;
      }
      return `أدخل رمز التحقق المرسل عبر SMS إلى ${normalizedPhone}`;
    }
    if (step === "reset_password") {
      return "اختر كلمة مرور جديدة لحسابك";
    }
    if (step === "complete_profile") {
      return "أكمل ملفك الشخصي لإتمام التسجيل";
    }
    return "أدخل رقم هاتفك للمتابعة";
  }

  const pillBoxSx = (hasError: boolean) => ({
    display: "flex",
    alignItems: "center",
    gap: 1,
    bgcolor: "#FFFFFF",
    border: hasError ? "1.5px solid #EF4444" : "1px solid #E2E8F0",
    borderRadius: 3.5,
    px: 2,
    py: 1.25,
    transition: "border-color 0.2s",
    "&:focus-within": {
      borderColor: hasError ? "#EF4444" : "primary.main",
    },
  });

  return (
    <Box
      sx={{
        height: "100dvh",
        bgcolor: "#F8FAFC",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        position: "relative",
        overflow: "hidden",
        overflowY: step === "complete_profile" ? "auto" : "hidden",
        scrollbarWidth: "none",
        msOverflowStyle: "none",
        "&::-webkit-scrollbar": { display: "none" },
      }}
    >
      <Container maxWidth="xs" sx={{ pt: { xs: 3.5, sm: 4.5 }, pb: 1, position: "relative", zIndex: 2 }}>
        {/* Official Transparent BATKA Logo (No Background) */}
        <Box sx={{ display: "flex", justifyContent: "center", mb: 2 }}>
          <Box
            component="img"
            src="/batka-logo-blue.png"
            alt="BATKA"
            sx={{ height: 62, width: "auto", display: "block" }}
          />
        </Box>

        <Stack direction="row" justifyContent="center" alignItems="center" spacing={1} sx={{ mb: 0.75 }}>
          <Typography variant="h5" fontWeight={800}>
            أهلاً بك
          </Typography>
          <WavingHandIcon color="primary" sx={{ fontSize: 26 }} />
        </Stack>
        <Typography variant="body2" color="text.secondary" align="center" sx={{ mb: 2.5 }}>
          {renderSubtitle()}
        </Typography>

        {step === "phone" && (
          <Box component="form" onSubmit={handlePhoneSubmit} noValidate>
            <Box sx={{ ...pillBoxSx(Boolean(phoneError)), mb: 0.75 }}>
              <MobileIcon sx={{ color: "primary.main", fontSize: 20 }} />
              <Typography
                variant="body2"
                fontWeight={700}
                sx={{ color: "text.primary", direction: "ltr" }}
              >
                +970
              </Typography>
              <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
              <InputBase
                fullWidth
                placeholder="05XXXXXXXX"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (phoneError) setPhoneError("");
                }}
                inputProps={{
                  dir: "ltr",
                  inputMode: "tel",
                  style: { textAlign: "left", fontWeight: 500 },
                }}
              />
            </Box>

            <Typography
              variant="caption"
              color={phoneError ? "error" : "text.secondary"}
              display="block"
              sx={{ mb: 2.5, textAlign: "start" }}
            >
              {phoneError || "أدخل رقم الجوال الصحيح للمتابعة مبدوءاً بـ 05"}
            </Typography>

            <Button
              type="submit"
              fullWidth
              size="large"
              disabled={loading}
              variant="contained"
              sx={{
                py: 1.45,
                borderRadius: 3.5,
                fontWeight: 700,
                bgcolor: isPhoneValid ? "primary.main" : "#E3ECFA",
                color: isPhoneValid ? "#FFFFFF" : "primary.dark",
                "&:hover": {
                  bgcolor: isPhoneValid ? "primary.dark" : "#D4E2F7",
                },
              }}
            >
              {loading ? <CircularProgress size={22} color="inherit" /> : "متابعة"}
            </Button>
          </Box>
        )}

        {step === "password" && (
          <Box component="form" onSubmit={handlePasswordLogin} noValidate>
            <Box sx={{ ...pillBoxSx(Boolean(passwordError)), mb: 0.75 }}>
              <LockIcon sx={{ color: "primary.main", fontSize: 20 }} />
              <InputBase
                fullWidth
                type={showPassword ? "text" : "password"}
                placeholder="كلمة المرور"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (passwordError) setPasswordError("");
                }}
                endAdornment={
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      onClick={() => setShowPassword((prev) => !prev)}
                      edge="end"
                      aria-label="toggle password visibility"
                    >
                      {showPassword ? <EyeOffIcon fontSize="small" /> : <EyeIcon fontSize="small" />}
                    </IconButton>
                  </InputAdornment>
                }
              />
            </Box>

            {passwordError ? (
              <Typography variant="caption" color="error" display="block" sx={{ mb: 2, textAlign: "start" }}>
                {passwordError}
              </Typography>
            ) : (
              <Box sx={{ mb: 2 }} />
            )}

            <Button
              type="submit"
              fullWidth
              size="large"
              disabled={loading}
              variant="contained"
              sx={{ py: 1.45, borderRadius: 3.5, fontWeight: 700, mb: 1.5 }}
            >
              {loading ? <CircularProgress size={22} color="inherit" /> : "تسجيل الدخول"}
            </Button>

            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
              <Button size="small" disabled={loading} onClick={() => handleSwitchToOtp("reset")}>
                نسيت كلمة المرور؟
              </Button>
              <Button size="small" disabled={loading} onClick={() => handleSwitchToOtp("login")}>
                الدخول باستخدام OTP
              </Button>
            </Stack>

            <Button fullWidth size="small" color="inherit" onClick={() => setStep("phone")}>
              تغيير رقم الهاتف
            </Button>
          </Box>
        )}

        {step === "otp" && (
          <Box component="form" onSubmit={handleVerifyOtp} noValidate>
            <Box sx={{ ...pillBoxSx(Boolean(otpError)), mb: 0.75 }}>
              <InputBase
                fullWidth
                placeholder="أدخل رمز التحقق (OTP)"
                value={otp}
                onChange={(e) => {
                  setOtp(e.target.value);
                  if (otpError) setOtpError("");
                }}
                inputProps={{
                  dir: "ltr",
                  inputMode: "numeric",
                  maxLength: 6,
                  style: { textAlign: "center", letterSpacing: 6, fontWeight: 700 },
                }}
              />
            </Box>

            {otpError ? (
              <Typography variant="caption" color="error" display="block" sx={{ mb: 2, textAlign: "start" }}>
                {otpError}
              </Typography>
            ) : (
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 2, textAlign: "center" }}>
                {devOtpHint ? `رمز التجربة (SMS): ${devOtpHint}` : "تحقق من رسائل SMS الواردة"}
              </Typography>
            )}

            <Button
              type="submit"
              fullWidth
              size="large"
              disabled={loading}
              variant="contained"
              sx={{ py: 1.45, borderRadius: 3.5, fontWeight: 700, mb: 1.5 }}
            >
              {loading ? <CircularProgress size={22} color="inherit" /> : "تحقق ومتابعة"}
            </Button>

            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Button size="small" disabled={loading} onClick={() => requestOtp(normalizedPhone, otpPurpose)}>
                إعادة إرسال الرمز
              </Button>
              <Button size="small" onClick={() => setStep("phone")}>
                تغيير رقم الهاتف
              </Button>
            </Stack>
          </Box>
        )}

        {step === "reset_password" && (
          <Box component="form" onSubmit={handleResetPassword} noValidate>
            <Box sx={{ ...pillBoxSx(Boolean(resetError)), mb: 1.5 }}>
              <LockIcon sx={{ color: "primary.main", fontSize: 20 }} />
              <InputBase
                fullWidth
                type="password"
                placeholder="كلمة المرور الجديدة (6 أحرف فأكثر)"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (resetError) setResetError("");
                }}
              />
            </Box>

            <Box sx={{ ...pillBoxSx(Boolean(resetError)), mb: 0.75 }}>
              <LockIcon sx={{ color: "primary.main", fontSize: 20 }} />
              <InputBase
                fullWidth
                type="password"
                placeholder="تأكيد كلمة المرور الجديدة"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (resetError) setResetError("");
                }}
              />
            </Box>

            {resetError ? (
              <Typography variant="caption" color="error" display="block" sx={{ mb: 2, textAlign: "start" }}>
                {resetError}
              </Typography>
            ) : (
              <Box sx={{ mb: 2 }} />
            )}

            <Button
              type="submit"
              fullWidth
              size="large"
              disabled={loading}
              variant="contained"
              sx={{ py: 1.45, borderRadius: 3.5, fontWeight: 700 }}
            >
              {loading ? <CircularProgress size={22} color="inherit" /> : "حفظ كلمة المرور والدخول"}
            </Button>
          </Box>
        )}

        {step === "complete_profile" && (
          <Box component="form" onSubmit={handleCompleteProfile} noValidate>
            <Stack spacing={1.25}>
              <Box>
                <Box sx={pillBoxSx(Boolean(profileErrors.name))}>
                  <PersonIcon sx={{ color: "primary.main", fontSize: 20 }} />
                  <InputBase
                    fullWidth
                    placeholder="الاسم الكامل"
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (profileErrors.name) setProfileErrors((p) => ({ ...p, name: "" }));
                    }}
                  />
                </Box>
                {profileErrors.name && (
                  <Typography variant="caption" color="error" sx={{ mt: 0.5, display: "block" }}>
                    {profileErrors.name}
                  </Typography>
                )}
              </Box>

              <Box>
                <Box sx={pillBoxSx(Boolean(profileErrors.password))}>
                  <LockIcon sx={{ color: "primary.main", fontSize: 20 }} />
                  <InputBase
                    fullWidth
                    type="password"
                    placeholder="إنشاء كلمة مرور (6 أحرف فأكثر)"
                    value={profilePassword}
                    onChange={(e) => {
                      setProfilePassword(e.target.value);
                      if (profileErrors.password) setProfileErrors((p) => ({ ...p, password: "" }));
                    }}
                  />
                </Box>
                {profileErrors.password && (
                  <Typography variant="caption" color="error" sx={{ mt: 0.5, display: "block" }}>
                    {profileErrors.password}
                  </Typography>
                )}
              </Box>

              <Box sx={pillBoxSx(false)}>
                <LocationIcon sx={{ color: "primary.main", fontSize: 20 }} />
                <Select
                  fullWidth
                  variant="standard"
                  disableUnderline
                  value={governorate}
                  onChange={(e) => setGovernorate(e.target.value)}
                  sx={{ fontSize: "0.95rem" }}
                >
                  {GOVERNORATES.map((g) => (
                    <MenuItem key={g.value} value={g.value}>
                      {g.label}
                    </MenuItem>
                  ))}
                </Select>
              </Box>

              <Box>
                <Box sx={pillBoxSx(Boolean(profileErrors.area))}>
                  <InputBase
                    fullWidth
                    placeholder="المنطقة أو الحي (مثال: الرمال / تل الهوا)"
                    value={area}
                    onChange={(e) => {
                      setArea(e.target.value);
                      if (profileErrors.area) setProfileErrors((p) => ({ ...p, area: "" }));
                    }}
                  />
                </Box>
                {profileErrors.area && (
                  <Typography variant="caption" color="error" sx={{ mt: 0.5, display: "block" }}>
                    {profileErrors.area}
                  </Typography>
                )}
              </Box>

              <Box>
                <Box sx={pillBoxSx(Boolean(profileErrors.details))}>
                  <InputBase
                    fullWidth
                    placeholder="العنوان التفصيلي (الشارع، المعلم القريب)"
                    value={addressDetails}
                    onChange={(e) => {
                      setAddressDetails(e.target.value);
                      if (profileErrors.details) setProfileErrors((p) => ({ ...p, details: "" }));
                    }}
                  />
                </Box>
                {profileErrors.details && (
                  <Typography variant="caption" color="error" sx={{ mt: 0.5, display: "block" }}>
                    {profileErrors.details}
                  </Typography>
                )}
              </Box>

              {profileErrors.general && (
                <Typography variant="caption" color="error" display="block">
                  {profileErrors.general}
                </Typography>
              )}

              <Button
                type="submit"
                fullWidth
                size="large"
                disabled={loading}
                variant="contained"
                sx={{ py: 1.45, borderRadius: 3.5, fontWeight: 700, mt: 0.5 }}
              >
                {loading ? <CircularProgress size={22} color="inherit" /> : "حفظ الملف الشخصي والدخول"}
              </Button>
            </Stack>
          </Box>
        )}

        <Stack
          direction="row"
          justifyContent="center"
          alignItems="center"
          spacing={0.75}
          sx={{ mt: 1.75, color: "text.secondary" }}
        >
          <ShieldIcon sx={{ fontSize: 16 }} />
          <Typography variant="caption">بياناتك آمنة ومحمية</Typography>
        </Stack>

        <Box sx={{ textAlign: "center", mt: 1 }}>
          <Button size="small" onClick={onGuest} sx={{ fontWeight: 700 }}>
            المتابعة كزائر
          </Button>
        </Box>

        <InstallAppPrompt inline />
      </Container>

      {/* Premium Parcel Delivery Scene Illustration */}
      <DeliverySceneIllustration />
    </Box>
  );
}
