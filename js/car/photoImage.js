const MAX_SIDE = 1600;
const QUALITY = 0.85;

function canvasToBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Não foi possível preparar a imagem."))), "image/jpeg", quality);
  });
}

export async function resizePhoto(file) {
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
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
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
    const radius = Math.max(4, side / 6);

    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - side / 2, cy - side / 2, side, side);
    ctx.clip();
    ctx.filter = `blur(${radius}px)`;
    ctx.drawImage(bitmap, 0, 0);
    ctx.restore();

    return URL.createObjectURL(await canvasToBlob(canvas, 0.9));
  } finally {
    bitmap.close?.();
  }
}
