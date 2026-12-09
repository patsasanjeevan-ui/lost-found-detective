/**
 * Client-side image compression/resizing before upload.
 * Keeps photos lightweight while validating JPEG, PNG, or WEBP format.
 */
export async function compressImageFile(file, maxDimension = 1280, quality = 0.82) {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!file || !allowed.includes(file.type)) {
    throw new Error('Only JPEG, PNG, or WEBP images are allowed.');
  }

  // Skip canvas re-encoding if already small (< 300 KB)
  if (file.size <= 300 * 1024) {
    return {
      file,
      compressed: false,
      originalKb: Math.round(file.size / 1024),
      finalKb: Math.round(file.size / 1024),
    };
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = bitmapUrl;
    });

    let { width, height } = img;
    if (width > maxDimension || height > maxDimension) {
      const scale = Math.min(maxDimension / width, maxDimension / height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, width, height);

    const outMime = file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, outMime, quality)
    );

    if (!blob || blob.size >= file.size) {
      return {
        file,
        compressed: false,
        originalKb: Math.round(file.size / 1024),
        finalKb: Math.round(file.size / 1024),
      };
    }

    const ext = outMime === 'image/webp' ? '.webp' : '.jpg';
    const cleanName = file.name.replace(/\.[^.]+$/, '') + ext;
    const compressedFile = new File([blob], cleanName, { type: outMime });

    return {
      file: compressedFile,
      compressed: true,
      originalKb: Math.round(file.size / 1024),
      finalKb: Math.round(compressedFile.size / 1024),
    };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}
