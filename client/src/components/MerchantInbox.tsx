import { useCallback, useEffect, useState } from "react";
import { Box, Button, Card, CardContent, Stack, TextField, Typography } from "@mui/material";

interface Message {
  id: string;
  sender: "MERCHANT" | "ADMIN";
  text: string;
  at: string;
  hasAttachment: boolean;
}

interface Thread {
  merchantId: string;
  merchantName: string;
  messages: Message[];
}

/** A photo loads only when it is opened (AC 17.4). */
export function AttachmentLink({ url }: { url: string }) {
  const [image, setImage] = useState<string | null>(null);
  return image ? (
    <Box component="img" src={image} alt="الفاتورة" sx={{ maxWidth: "100%", maxHeight: 260, borderRadius: 1, mt: 0.5, border: "1px solid #E2E8F0" }} />
  ) : (
    <Button
      size="small"
      onClick={() =>
        void fetch(url)
          .then((r) => r.json())
          .then((d) => setImage(d.attachment ?? null))
      }
    >
      عرض صورة الفاتورة
    </Button>
  );
}

/** Staff view of every merchant conversation, with replies (Story 17). */
export function MerchantInbox() {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await (await fetch("/api/admin/merchant-messages")).json();
      if (data.ok) setThreads(data.threads);
    } catch {
      setError("تعذر الاتصال بالخادم");
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 20_000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function reply(merchantId: string) {
    const text = (drafts[merchantId] ?? "").trim();
    if (!text) return;
    const res = await fetch(`/api/admin/merchant-messages/${merchantId}/reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (res.ok) {
      setDrafts({ ...drafts, [merchantId]: "" });
      await load();
    } else {
      setError("تعذر إرسال الرد");
    }
  }

  return (
    <Stack spacing={2}>
      <Typography variant="h6" fontWeight={800}>
        رسائل المتاجر
      </Typography>
      {error && <Typography color="error">{error}</Typography>}
      {threads.length === 0 && <Typography color="text.secondary">لا توجد رسائل من المتاجر بعد.</Typography>}
      {threads.map((t) => (
        <Card key={t.merchantId} sx={{ borderRadius: 2 }}>
          <CardContent>
            <Typography fontWeight={800} gutterBottom>
              {t.merchantName}
            </Typography>
            <Stack spacing={1} sx={{ mb: 1.5 }}>
              {t.messages.map((m) => (
                <Box
                  key={m.id}
                  sx={{
                    p: 1.25,
                    borderRadius: 2,
                    bgcolor: m.sender === "ADMIN" ? "#EEF3FB" : "#F8FAFC",
                    border: "1px solid #E2E8F0",
                  }}
                >
                  <Typography variant="caption" color="primary" fontWeight={700}>
                    {m.sender === "ADMIN" ? "الإدارة" : "المتجر"} · {new Date(m.at).toLocaleString("ar-EG")}
                  </Typography>
                  <Typography variant="body2">{m.text}</Typography>
                  {m.hasAttachment && <AttachmentLink url={`/api/admin/merchant-messages/${m.id}/attachment`} />}
                </Box>
              ))}
            </Stack>
            <Stack direction="row" spacing={1}>
              <TextField
                fullWidth
                size="small"
                placeholder="اكتب ردك للمتجر..."
                value={drafts[t.merchantId] ?? ""}
                onChange={(e) => setDrafts({ ...drafts, [t.merchantId]: e.target.value })}
              />
              <Button variant="contained" onClick={() => void reply(t.merchantId)}>
                إرسال
              </Button>
            </Stack>
          </CardContent>
        </Card>
      ))}
    </Stack>
  );
}
