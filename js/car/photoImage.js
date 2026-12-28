const MAX_SIDE = 1600;
const QUALITY = 0.85;

function canvasToBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Não foi possível preparar a imagem."))), "image/jpeg", quality);
  });
}

export async function resizePhoto(file, maxSide = MAX_SIDE) {
  if (!file || !String(file.type || "").startsWith("image/")) {
    throw new Error("Escolhe uma imagem (JPG, PNG ou HEIC).");
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Escolhe uma imagem (JPG, PNG ou HEIC).");
  }
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    return await canvasToBlob(canvas, QUALITY);
  } finally {
    bitmap.close?.();
  }
}

// O chamador revoga o URL devolvido (URL.revokeObjectURL).
export async function renderPhotoUrl(blob, photoSettings) {
  const blur = photoSettings && photoSettings.blur;
  if (!blur || !blur.on) return URL.createObjectURL(blob);

  const bitmap = await createImageBitmap(blob);
  try {
    const w = bitmap.width;
    const h = bitmap.height;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0);

    const side = Math.max(1, (Number(blur.size) / 100) * w);
    const cx = (Number(blur.x) / 100) * w;
    const cy = (Number(blur.y) / 100) * h;

    // Pixelização: funciona em todos os browsers (o Safari não tem ctx.filter).
    const x0 = Math.max(0, Math.round(cx - side / 2));
    const y0 = Math.max(0, Math.round(cy - side / 2));
    const x1 = Math.min(w, Math.round(cx + side / 2));
    const y1 = Math.min(h, Math.round(cy + side / 2));
    const rw = x1 - x0;
    const rh = y1 - y0;
    if (rw > 0 && rh > 0) {
      const cell = Math.max(4, side / 12);
      const tiny = document.createElement("canvas");
      tiny.width = Math.max(1, Math.round(rw / cell));
      tiny.height = Math.max(1, Math.round(rh / cell));
      const tctx = tiny.getContext("2d");
      tctx.imageSmoothingEnabled = true;
      tctx.drawImage(canvas, x0, y0, rw, rh, 0, 0, tiny.width, tiny.height);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y0, rw, rh);
      ctx.clip();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, x0, y0, rw, rh);
      ctx.restore();
    }

    return URL.createObjectURL(await canvasToBlob(canvas, 0.9));
  } finally {
    bitmap.close?.();
  }
}
