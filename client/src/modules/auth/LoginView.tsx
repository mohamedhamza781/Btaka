import { useState, type FormEvent } from "react";
import { clearRemembered, saveRemembered, type RememberableRole } from "../../utils/remembered-login.ts";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  FormControlLabel,
  IconButton,
  InputAdornment,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import {
  EmailOutlined as EmailIcon,
  LockOutlined as LockIcon,
  PhoneOutlined as PhoneIcon,
  Visibility,
  VisibilityOff,
} from "@mui/icons-material";
import { InstallAppPrompt } from "../../components/InstallAppPrompt.tsx";

export type LoginRole = "customer" | "merchant" | "courier" | "admin" | "ops";

export interface StaffAuthPayload {
  userId?: string;
  displayName?: string;
  roleName?: string;
  permissions?: string[];
}

interface LoginViewProps {
  role: LoginRole;
  onSuccess: (
    target: "/customer" | "/merchant" | "/courier" | "/admin" | "/ops",
    auth?: StaffAuthPayload,
  ) => void;
  onBack?: () => void;
}

const ROLE_META: Record<
  LoginRole,
  {
    title: string;
    badge: string;
    usesEmail: boolean;
    usesPassword: boolean;
    defaultIdentifier: string;
    target: "/customer" | "/merchant" | "/courier" | "/admin" | "/ops";
  }
> = {
  customer: {
    title: "تسجيل دخول العميل",
    badge: "بوابة الأفراد · B2C",
    usesEmail: false,
    usesPassword: false,
    defaultIdentifier: "0599111222",
    target: "/customer",
  },
  merchant: {
    title: "تسجيل دخول التاجر",
    badge: "بوابة التجار · B2B",
    usesEmail: true,
    usesPassword: true,
    defaultIdentifier: "store@example.test",
    target: "/merchant",
  },
  courier: {
    title: "تسجيل دخول المندوب",
    badge: "بوابة المندوب",
    usesEmail: false,
    usesPassword: true,
    defaultIdentifier: "0500000003",
    target: "/courier",
  },
  admin: {
    title: "تسجيل دخول الإدارة",
    badge: "لوحة الإدارة",
    usesEmail: true,
    usesPassword: true,
    defaultIdentifier: "ops@example.test",
    target: "/admin",
  },
  ops: {
    title: "لوحة المتابعة والرقابة",
    badge: "المتابعة والرقابة",
    usesEmail: true,
    usesPassword: true,
    defaultIdentifier: "ops@example.test",
    target: "/ops",
  },
};

/**
 * Minimalist centered Login form for dashboard portals:
 * transparent blue BATKA logo at the top, followed directly by the login fields.
 */
export function LoginView({ role, onSuccess }: LoginViewProps) {
  const meta = ROLE_META[role];
  // Demo credentials are prefilled only by the local development server.
  const isDev = Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
  const [identifier, setIdentifier] = useState(isDev ? meta.defaultIdentifier : "");
  const [password, setPassword] = useState(isDev ? "123456" : "");
  const [showPassword, setShowPassword] = useState(false);
  // Merchants and couriers use their own phone, so they stay signed in unless they opt out.
  const [remember, setRemember] = useState(role === "merchant" || role === "courier");
  const [submitting, setSubmitting] = useState(false);
  const [identifierError, setIdentifierError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  // Stores can sign themselves up; the dashboard approves them before the first login.
  const [registering, setRegistering] = useState(false);
  const [storeName, setStoreName] = useState("");
  const [registered, setRegistered] = useState("");
  const [storePhone, setStorePhone] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [walletNumber, setWalletNumber] = useState("");

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setIdentifierError("");
    setPasswordError("");
    if (storeName.trim().length < 2) {
      setIdentifierError("يرجى إدخال اسم المتجر");
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(identifier.trim())) {
      setIdentifierError("يرجى إدخال بريد إلكتروني صحيح");
      return;
    }
    if (!/^[0-9+\s-]{7,20}$/.test(storePhone.trim())) {
      setIdentifierError("يرجى إدخال رقم جوال المتجر");
      return;
    }
    if (password.length < 8) {
      setPasswordError("كلمة المرور يجب أن تكون 8 أحرف على الأقل");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/merchant-register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: storeName.trim(),
          email: identifier.trim(),
          password,
          phone: storePhone.trim(),
          bankName: bankName.trim() || undefined,
          bankAccountNumber: bankAccountNumber.trim() || undefined,
          walletNumber: walletNumber.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        setPasswordError(data.messageAr ?? "تعذر إرسال طلب التسجيل");
        return;
      }
      setRegistered(data.messageAr);
    } catch {
      setPasswordError("تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setIdentifierError("");
    setPasswordError("");
    if (identifier.trim().length < 4) {
      setIdentifierError(
        meta.usesEmail ? "يرجى إدخال بريد إلكتروني صحيح" : "يرجى إدخال رقم هاتف صحيح",
      );
      return;
    }
    if (meta.usesPassword && password.trim().length < 4) {
      setPasswordError("كلمة المرور يجب أن لا تقل عن 4 أحرف");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role,
          identifier,
          password: meta.usesPassword ? password : null,
          remember: role === "customer" ? undefined : role === "courier" ? true : remember,
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        setPasswordError(data.messageAr ?? "بيانات الدخول غير صحيحة");
        return;
      }
      const auth = {
        userId: data.userId,
        displayName: data.displayName,
        roleName: data.roleName,
        permissions: data.permissions,
      };
      if (role !== "customer") {
        if (remember || role === "courier") saveRemembered(role as RememberableRole, auth);
        else clearRemembered(role as RememberableRole);
      }
      onSuccess(meta.target, auth);
    } catch {
      setPasswordError("تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Box
      sx={{
        minHeight: "100vh",
        bgcolor: "#F8FAFC",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        p: 2,
      }}
    >
      <Card
        variant="outlined"
        sx={{
          width: "100%",
          maxWidth: 420,
          borderRadius: 3,
          borderColor: "#E2E8F0",
          bgcolor: "#FFFFFF",
        }}
      >
        <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
          <Stack alignItems="center" spacing={1.25} sx={{ mb: 3.5 }}>
            <Box
              component="img"
              src="/batka-logo-blue.png"
              alt="BATKA"
              sx={{ height: 56, width: "auto", display: "block" }}
            />
            <Chip
              label={meta.badge}
              color="primary"
              variant="outlined"
              size="small"
              sx={{ fontWeight: 700 }}
            />
            <Typography variant="h6" fontWeight={800} align="center">
              {registering ? "تسجيل متجر جديد" : meta.title}
            </Typography>
          </Stack>

          {registered ? (
            <Stack spacing={2}>
              <Alert severity="success">{registered}</Alert>
              <Button
                onClick={() => {
                  setRegistered("");
                  setRegistering(false);
                  setPassword("");
                }}
              >
                العودة لتسجيل الدخول
              </Button>
            </Stack>
          ) : (
          <Box component="form" onSubmit={registering ? handleRegister : handleSubmit} noValidate>
            <Stack spacing={2.25}>
              {registering && (
                <TextField
                  fullWidth
                  label="اسم المتجر"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
              )}
              {registering && (<>
                <TextField fullWidth label="رقم جوال المتجر" value={storePhone} onChange={(e) => setStorePhone(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { dir: "ltr" } }} />
                <TextField fullWidth label="اسم البنك (اختياري)" value={bankName} onChange={(e) => setBankName(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
                <TextField fullWidth label="رقم الحساب البنكي (اختياري)" value={bankAccountNumber} onChange={(e) => setBankAccountNumber(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { dir: "ltr" } }} />
                <TextField fullWidth label="رقم المحفظة (اختياري)" value={walletNumber} onChange={(e) => setWalletNumber(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { dir: "ltr" } }} />
              </>)}
              <TextField
                fullWidth
                label={meta.usesEmail ? "البريد الإلكتروني" : "رقم الهاتف"}
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  if (identifierError) setIdentifierError("");
                }}
                error={Boolean(identifierError)}
                helperText={identifierError}
                slotProps={{
                  inputLabel: { shrink: true },
                }}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      {meta.usesEmail ? (
                        <EmailIcon color="action" fontSize="small" />
                      ) : (
                        <PhoneIcon color="action" fontSize="small" />
                      )}
                    </InputAdornment>
                  ),
                }}
              />

              {meta.usesPassword && (
                <TextField
                  fullWidth
                  label="كلمة المرور"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (passwordError) setPasswordError("");
                  }}
                  error={Boolean(passwordError)}
                  helperText={passwordError}
                  slotProps={{
                    inputLabel: { shrink: true },
                  }}
                  InputProps={{
                    startAdornment: (
                      <InputAdornment position="start">
                        <LockIcon color="action" fontSize="small" />
                      </InputAdornment>
                    ),
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          size="small"
                          onClick={() => setShowPassword((prev) => !prev)}
                          edge="end"
                          aria-label="إظهار أو إخفاء كلمة المرور"
                        >
                          {showPassword ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                        </IconButton>
                      </InputAdornment>
                    ),
                  }}
                />
              )}

              {role !== "customer" && role !== "courier" && !registering && (
                <FormControlLabel
                  sx={{ mx: 0, justifyContent: "space-between", flexDirection: "row-reverse" }}
                  control={
                    <Switch checked={remember} onChange={(e) => setRemember(e.target.checked)} color="primary" />
                  }
                  label={
                    <Box>
                      <Typography variant="body2" fontWeight={700}>
                        حفظ تسجيل الدخول
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {remember
                          ? role === "admin" || role === "ops"
                            ? "تبقى مسجلاً لمدة 7 أيام على هذا الجهاز"
                            : "تبقى مسجلاً لمدة 30 يوماً على هذا الجهاز"
                          : "ينتهي الدخول بعد 12 ساعة"}
                      </Typography>
                    </Box>
                  }
                />
              )}

              <Button
                type="submit"
                fullWidth
                size="large"
                variant="contained"
                disabled={submitting}
                sx={{ py: 1.35, borderRadius: 2.5, fontWeight: 700, fontSize: "1rem" }}
              >
                {submitting ? (
                  <CircularProgress size={22} color="inherit" />
                ) : registering ? (
                  "إرسال طلب التسجيل"
                ) : (
                  "تسجيل الدخول"
                )}
              </Button>
              {role === "merchant" && (
                <Button
                  size="small"
                  onClick={() => {
                    setRegistering((v) => !v);
                    setIdentifierError("");
                    setPasswordError("");
                  }}
                >
                  {registering ? "لديك حساب؟ تسجيل الدخول" : "متجر جديد؟ سجّل الآن"}
                </Button>
              )}
            </Stack>
          </Box>
          )}
          {(role === "merchant" || role === "courier") && <InstallAppPrompt />}
        </CardContent>
      </Card>
    </Box>
  );
}
