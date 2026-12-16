/** Uploads, reads and deletes one tiny image to prove the R2 keys work. */
import { deleteImage, putImage, r2Config, signStoredImage } from "../server/adapters/cloudflare/r2.ts";

const config = r2Config();
if (!config) {
  console.error("Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET first.");
  process.exit(1);
}
const pixel =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const stored = await putImage(config, pixel, "receipts");
console.log("1/3 upload: ok");
const read = await fetch(signStoredImage(stored, config) as string);
console.log(`2/3 signed read: ${read.ok ? "ok" : `FAILED (HTTP ${read.status})`}`);
const unsigned = await fetch(stored);
console.log(`     unsigned read is refused: ${unsigned.ok ? "NO - the bucket is public!" : "ok"}`);
await deleteImage(config, stored);
console.log("3/3 delete: ok");
process.exit(read.ok && !unsigned.ok ? 0 : 1);
