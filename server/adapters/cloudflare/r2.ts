import { createHash, createHmac, randomUUID } from "node:crypto";

/**
 * Cloudflare R2 storage for every uploaded image (Story 22), over the S3 API
 * with AWS Signature V4. The bucket stays private: the database holds the
 * object address and readers get a signed link that expires. Disabled until all
 * four variables are set.
 */
export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

export type ImageFolder = "receipts" | "invoices" | "ads" | "payment-qr" | "avatars" | "delivery-proofs";

const SIGNING_WINDOW_SECONDS = 60 * 60;
const LINK_LIFETIME_SECONDS = 2 * SIGNING_WINDOW_SECONDS;

export function r2Config(env: NodeJS.ProcessEnv = process.env): R2Config | null {
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = env.R2_BUCKET?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

const host = (config: R2Config) => `${config.accountId}.r2.cloudflarestorage.com`;
const baseUrl = (config: R2Config) => `https://${host(config)}/${config.bucket}/`;

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();
const encode = (value: string) =>
  encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const amzDate = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");

interface SignInput {
  secretAccessKey: string;
  region: string;
  date: string;
  canonicalRequest: string;
}

function signature({ secretAccessKey, region, date, canonicalRequest }: SignInput): string {
  const day = date.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;
  const toSign = `AWS4-HMAC-SHA256\n${date}\n${scope}\n${sha256(canonicalRequest)}`;
  const key = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), "s3"), "aws4_request");
  return createHmac("sha256", key).update(toSign).digest("hex");
}

/** A GET link that works without credentials until it expires. */
export function presignGet(input: {
  host: string;
  path: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  now: number;
  expiresSeconds: number;
}): string {
  const date = amzDate(input.now);
  const query = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${input.accessKeyId}/${date.slice(0, 8)}/${input.region}/s3/aws4_request`],
    ["X-Amz-Date", date],
    ["X-Amz-Expires", String(input.expiresSeconds)],
    ["X-Amz-SignedHeaders", "host"],
  ]
    .map(([k, v]) => `${encode(k)}=${encode(v)}`)
    .join("&");
  const canonicalRequest = `GET\n${input.path}\n${query}\nhost:${input.host}\n\nhost\nUNSIGNED-PAYLOAD`;
  const signed = signature({ ...input, date, canonicalRequest });
  return `https://${input.host}${input.path}?${query}&X-Amz-Signature=${signed}`;
}

async function send(
  config: R2Config,
  method: "PUT" | "DELETE",
  key: string,
  body?: Buffer,
  contentType?: string,
): Promise<void> {
  const date = amzDate(Date.now());
  const path = `/${config.bucket}/${key}`;
  const payloadHash = sha256(body ?? "");
  const headers: Array<[string, string]> = [
    ...(contentType ? ([["content-type", contentType]] as Array<[string, string]>) : []),
    ["host", host(config)],
    ["x-amz-content-sha256", payloadHash],
    ["x-amz-date", date],
  ];
  const signedHeaders = headers.map(([name]) => name).join(";");
  const canonicalHeaders = headers.map(([name, value]) => `${name}:${value}\n`).join("");
  const canonicalRequest = `${method}\n${path}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const signed = signature({
    secretAccessKey: config.secretAccessKey,
    region: "auto",
    date,
    canonicalRequest,
  });
  const res = await fetch(`https://${host(config)}${path}`, {
    method,
    headers: {
      ...Object.fromEntries(headers.filter(([name]) => name !== "host")),
      Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${date.slice(0, 8)}/auto/s3/aws4_request, SignedHeaders=${signedHeaders}, Signature=${signed}`,
    },
    body: body ? new Uint8Array(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`R2 ${method} failed: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
}

/** Uploads an image data URL and returns the address to store. Throws on failure. */
export async function putImage(config: R2Config, dataUrl: string, folder: ImageFolder): Promise<string> {
  const match = /^data:(image\/(png|jpe?g|webp));base64,(.+)$/i.exec(dataUrl);
  if (!match) throw new Error("Not an image data URL");
  const [, contentType, extension, payload] = match;
  const key = `${folder}/${randomUUID()}.${extension.toLowerCase().replace("jpeg", "jpg")}`;
  await send(config, "PUT", key, Buffer.from(payload, "base64"), contentType.toLowerCase());
  return baseUrl(config) + key;
}

export async function deleteImage(config: R2Config, stored: string): Promise<void> {
  if (stored.startsWith(baseUrl(config))) {
    await send(config, "DELETE", stored.slice(baseUrl(config).length));
  }
}

/** Signs a stored R2 address; null for anything that is not one. */
export function signStoredImage(stored: string, config: R2Config, now = Date.now()): string | null {
  if (!stored.startsWith(baseUrl(config))) return null;
  // Rounding the time keeps one address for an hour, so browsers can cache it.
  const window = SIGNING_WINDOW_SECONDS * 1000;
  return presignGet({
    host: host(config),
    path: new URL(stored).pathname,
    region: "auto",
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    now: Math.floor(now / window) * window,
    expiresSeconds: LINK_LIFETIME_SECONDS,
  });
}
