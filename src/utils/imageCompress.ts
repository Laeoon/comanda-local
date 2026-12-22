/**
 * Compresses a Pago Móvil receipt photo in-browser using HTML5 Canvas so it remains
 * crisp and readable (bank, amount, reference) while staying compact (~45-95 KB)
 * for direct on-demand storage in Firestore's paymentReceipts collection.
 */
export async function compressReceiptImage(
  file: File,
  maxDimension = 920,
  quality = 0.68,
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      el.src = objectUrl;
    });

    const ratio = Math.min(1, maxDimension / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * ratio));
    const height = Math.max(1, Math.round(img.height * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo procesar la imagen.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    // Keep safely under 220 KB to respect Firestore quotas and keep mobile loads instant
    if (dataUrl.length > 220_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.5);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
