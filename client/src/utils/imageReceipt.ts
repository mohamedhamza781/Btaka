const MAX_UPLOAD_CHARS = 200_000; // about 150 kB of image

/**
 * Reads an uploaded image file and compresses it to a JPEG data URL suitable
 * for persisting on PaymentTransaction.receiptUrl and previewing in Admin/Ops.
 */
export async function readReceiptFileAsDataUrl(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Failed to read receipt file"));
    reader.readAsDataURL(file);
  });

  if (!rawDataUrl.startsWith("data:image/")) {
    throw new Error("Invalid image file");
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      // Shrink until it is small enough to send on a weak connection (AC 15.3).
      let result = rawDataUrl;
      for (const [maxDim, quality] of [[1100, 0.72], [1000, 0.6], [850, 0.55], [700, 0.5]]) {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        // JPEG has no transparency, so paint a white page first.
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        result = canvas.toDataURL("image/jpeg", quality);
        if (result.length <= MAX_UPLOAD_CHARS) break;
      }
      resolve(result);
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}
