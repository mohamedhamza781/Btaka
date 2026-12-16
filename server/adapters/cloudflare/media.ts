/**
 * The one place images are stored and linked (Story 22). R2 wins when it is
 * configured; otherwise receipts may use Cloudflare Images, and everything else
 * stays in the database as before.
 */
import { presentReceiptUrl, storeReceiptImage } from "./images.ts";
import { putImage, r2Config, signStoredImage, type ImageFolder, type R2Config } from "./r2.ts";

export async function storeImage(
  dataUrl: string,
  folder: ImageFolder,
  config: R2Config | null = r2Config(),
): Promise<string> {
  if (!config) return folder === "receipts" ? storeReceiptImage(dataUrl) : dataUrl;
  try {
    return await putImage(config, dataUrl, folder);
  } catch (error) {
    // The image is never lost: it stays in the database and the log says why.
    console.error("[r2] upload failed, keeping the image in the database:", error);
    return dataUrl;
  }
}

export function presentImage(stored: string | null, config: R2Config | null = r2Config()): string | null {
  if (!stored) return stored;
  return (config && signStoredImage(stored, config)) || presentReceiptUrl(stored);
}
