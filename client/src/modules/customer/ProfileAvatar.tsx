import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Avatar, Box, Button, CircularProgress, Stack } from "@mui/material";
import { compressAvatar } from "../../utils/imageAvatar.ts";

/** The stored photo address, shared by the profile card and the edit sheet. */
export function useAvatar(signedIn: boolean) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!signedIn) return;
    void fetch("/api/auth/customer/avatar")
      .then((res) => res.json())
      .then((data) => data.ok && setUrl(data.url ?? ""))
      .catch(() => {});
  }, [signedIn]);
  return [url, setUrl] as const;
}

export function ProfileAvatar({ url, fallback, size = 52 }: { url: string; fallback: string; size?: number }) {
  return (
    <Avatar
      src={url || undefined}
      alt="صورتي"
      sx={{ width: size, height: size, bgcolor: "#EEF3FB", color: "#1241B0", fontWeight: 800 }}
    >
      {fallback}
    </Avatar>
  );
}

/** Upload or remove, in the profile edit sheet: compressed on the device first (Story 24). */
export function ProfilePhotoEditor(props: {
  url: string;
  fallback: string;
  onChange: (url: string) => void;
  onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function save(image: string) {
    const res = await fetch("/api/auth/customer/avatar", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image }),
    });
    const data = await res.json();
    if (data.ok) props.onChange(data.url ?? "");
    else props.onError(data.messageAr ?? "تعذر حفظ الصورة");
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    try {
      await work();
    } catch {
      props.onError("تعذر رفع الصورة. تأكد من أنها صورة ومن اتصال الإنترنت.");
    } finally {
      setBusy(false);
    }
  }

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // choosing the same file again must still fire
    if (file) void run(async () => save(await compressAvatar(file)));
  }

  return (
    <Stack alignItems="center" spacing={1} sx={{ mb: 2 }}>
      <Box sx={{ position: "relative" }}>
        <ProfileAvatar url={props.url} fallback={props.fallback} size={84} />
        {busy && <CircularProgress size={84} sx={{ position: "absolute", inset: 0 }} />}
      </Box>
      <Stack direction="row" spacing={1}>
        <Button size="small" variant="outlined" disabled={busy} onClick={() => input.current?.click()}>
          {props.url ? "تغيير الصورة" : "إضافة صورة"}
        </Button>
        {props.url && (
          <Button size="small" color="error" disabled={busy} onClick={() => void run(() => save(""))}>
            إزالة الصورة
          </Button>
        )}
      </Stack>
      <input ref={input} type="file" accept="image/*" hidden onChange={onPick} />
    </Stack>
  );
}
