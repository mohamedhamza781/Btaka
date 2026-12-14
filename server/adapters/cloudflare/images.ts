import { createHmac, randomUUID } from "node:crypto";

/**
 * Cloudflare Images storage for receipt photos (Story 12). Disabled until all
 * four variables are set; receipts then stay in the database as before.
 */
export interface CloudflareImagesConfig {
  accountId: string;
  token: string;
  accountHash: string;
  signingKey: string;
}

const DELIVERY_ORIGIN = "https://imagedelivery.net";
const LINK_LIFETIME_SECONDS = 60 * 60;

export function cloudflareImagesConfig(
  env: NodeJS.ProcessEnv = process.env,
): CloudflareImagesConfig | null {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  const token = env.CLOUDFLARE_IMAGES_TOKEN;
  const accountHash = env.CLOUDFLARE_IMAGES_HASH;
  const signingKey = env.CLOUDFLARE_IMAGES_SIGNING_KEY;
  if (!accountId || !token || !accountHash || !signingKey) return null;
  return { accountId, token, accountHash, signingKey };
}

/**
 * Uploads a data URL as a private image and returns its unsigned delivery URL.
 * Returns the data URL unchanged when storage is disabled or the upload fails,
 * so an order never loses its receipt.
 */
export async function storeReceiptImage(
  dataUrl: string,
  config = cloudflareImagesConfig(),
): Promise<string> {
  if (!config) return dataUrl;
  try {
    const [header, payload] = dataUrl.split(",", 2);
    const type = header.slice("data:".length, header.indexOf(";"));
    const form = new FormData();
    form.set("file", new Blob([Buffer.from(payload, "base64")], { type }), `receipt-${randomUUID()}`);
    form.set("requireSignedURLs", "true");
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/images/v1`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${config.token}` },
        body: form,
        signal: AbortSignal.timeout(10_000),
      },
    );
    const body = (await res.json()) as { success?: boolean; result?: { id?: string } };
    const imageId = body.result?.id;
    if (!res.ok || !body.success || !imageId) throw new Error(`HTTP ${res.status}`);
    return `${DELIVERY_ORIGIN}/${config.accountHash}/${imageId}/public`;
  } catch (error) {
    console.error("[cloudflare-images] upload failed, keeping the receipt in the database:", error);
    return dataUrl;
  }
}

/** Adds a short-lived signature to stored Cloudflare links; other values pass through. */
export function presentReceiptUrl(
  stored: string | null,
  config = cloudflareImagesConfig(),
  now = Date.now(),
): string | null {
  if (!stored || !config || !stored.startsWith(`${DELIVERY_ORIGIN}/${config.accountHash}/`)) {
    return stored;
  }
  const url = new URL(stored);
  url.searchParams.set("exp", String(Math.floor(now / 1000) + LINK_LIFETIME_SECONDS));
  const signature = createHmac("sha256", config.signingKey)
    .update(`${url.pathname}?${url.searchParams.toString()}`)
    .digest("hex");
  url.searchParams.set("sig", signature);
  return url.toString();
}
