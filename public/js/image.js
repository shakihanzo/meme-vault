// 縮圖產生與格式轉換（canvas）

const THUMB_MAX = 400; // 縮圖最長邊（手機 3 欄網格 × 高 DPI 螢幕已足夠清晰）

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

// GIF：createImageBitmap 依規範會取「預設畫格／第一格」，因此縮圖是第一格的靜態圖。
// 原圖本身完全不經過這裡，維持原始檔案。
export async function makeThumbnail(blob) {
  const bmp = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, THUMB_MAX / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);

    let out = await canvasToBlob(canvas, 'image/webp', 0.8);
    if (!out || out.type !== 'image/webp') {
      // 不支援 webp 輸出的瀏覽器：改輸出 jpeg（先鋪白底，避免透明變黑）
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      out = await canvasToBlob(canvas, 'image/jpeg', 0.85);
    }
    if (!out) throw new Error('無法產生縮圖');
    return { blob: out, width: bmp.width, height: bmp.height };
  } finally {
    bmp.close();
  }
}

// 剪貼簿只接受 PNG：其他格式轉成 PNG（GIF 只會剩第一格）
export async function toPng(blob) {
  if (blob.type === 'image/png') return blob;
  const bmp = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext('2d').drawImage(bmp, 0, 0);
    const out = await canvasToBlob(canvas, 'image/png');
    if (!out) throw new Error('無法轉換成 PNG');
    return out;
  } finally {
    bmp.close();
  }
}
