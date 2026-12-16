/**
 * The one place images are stored and linked (Story 22): R2 when it is
 * configured, otherwise the database.
 */
import { deleteImage, putImage, r2Config, signStoredImage, type ImageFolder, type R2Config } from "./r2.ts";

export async function storeImage(
  dataUrl: string,
  folder: ImageFolder,
  config: R2Config | null = r2Config(),
): Promise<string> {
  if (!config) return dataUrl;
  try {
    return await putImage(config, dataUrl, folder);
  } catch (error) {
    // The image is never lost: it stays in the database and the log says why.
    console.error("[r2] upload failed, keeping the image in the database:", error);
    return dataUrl;
  }
}

/** Best effort: a leftover object is harmless, a failed request is not. */
export async function removeImage(stored: string | null, config: R2Config | null = r2Config()): Promise<void> {
  if (!stored || !config) return;
  await deleteImage(config, stored).catch((error) => console.error("[r2] delete failed:", error));
}

export function presentImage(stored: string | null, config: R2Config | null = r2Config()): string | null {
  if (!stored) return stored;
  return (config && signStoredImage(stored, config)) || stored;
}
