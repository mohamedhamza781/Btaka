import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Avatar, Box, Button, CircularProgress, Stack } from "@mui/material";
import { compressAvatar } from "../../utils/imageAvatar.ts";

/** The customer's own photo: compressed on the device, then uploaded (Story 24). */
export function ProfileAvatar(props: {
  signedIn: boolean;
  fallback: string;
  onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!props.signedIn) return;
    void fetch("/api/auth/customer/avatar")
      .then((res) => res.json())
      .then((data) => data.ok && setUrl(data.url ?? ""))
      .catch(() => {});
  }, [props.signedIn]);

  async function save(image: string) {
    const res = await fetch("/api/auth/customer/avatar", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image }),
    });
    const data = await res.json();
    if (data.ok) setUrl(data.url ?? "");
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

  const linkSx = { color: "#FFFFFF", minWidth: "auto", p: 0, fontSize: "0.68rem", textDecoration: "underline" };

  return (
    <Stack alignItems="center" spacing={0.25}>
      <Box sx={{ position: "relative" }}>
        <Avatar
          src={url || undefined}
          alt="صورتي"
          sx={{ width: 52, height: 52, bgcolor: "#FFFFFF", color: "#1241B0", fontWeight: 800 }}
        >
          {props.fallback}
        </Avatar>
        {busy && <CircularProgress size={52} sx={{ position: "absolute", inset: 0, color: "#FFD54A" }} />}
      </Box>
      {props.signedIn && (
        <Stack direction="row" spacing={0.75}>
          <Button size="small" disabled={busy} onClick={() => input.current?.click()} sx={linkSx}>
            {url ? "تغيير" : "إضافة صورة"}
          </Button>
          {url && (
            <Button size="small" disabled={busy} onClick={() => void run(() => save(""))} sx={linkSx}>
              إزالة
            </Button>
          )}
        </Stack>
      )}
      <input ref={input} type="file" accept="image/*" hidden onChange={onPick} />
    </Stack>
  );
}
