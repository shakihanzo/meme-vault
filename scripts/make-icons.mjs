// 產生 PWA 圖示（不需要任何套件）：node scripts/make-icons.mjs
// 圖案：橘粉漸層底 + 白色「相片」符號。想換圖示，直接用自己的 PNG 覆蓋 public/icons/ 即可。
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function crc32(buf) {
  let crc = 0xffffffff;
  for (const b of buf) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function inRoundRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const dx = Math.max(x0 + r - x, 0, x - (x1 - r));
  const dy = Math.max(y0 + r - y, 0, y - (y1 - r));
  return dx * dx + dy * dy <= r * r;
}

function inTriangle(px, py, [ax, ay], [bx, by], [cx, cy]) {
  const s = (x1, y1, x2, y2, x3, y3) => (x1 - x3) * (y2 - y3) - (x2 - x3) * (y1 - y3);
  const d1 = s(px, py, ax, ay, bx, by);
  const d2 = s(px, py, bx, by, cx, cy);
  const d3 = s(px, py, cx, cy, ax, ay);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

const WHITE = [255, 255, 255, 255];

function sample(u, v, maskable) {
  if (!maskable && !inRoundRect(u, v, 0, 0, 1, 1, 0.22)) return [0, 0, 0, 0];
  const t = (u + v) / 2;
  const bg = [255 + (255 - 255) * t, 159 + (64 - 159) * t, 28 + (129 - 28) * t, 255];
  // maskable 圖示的安全區是中間 80% 圓形，圖案縮小一點
  const s = maskable ? 0.58 : 0.7;
  const x = (u - 0.5) / s + 0.5;
  const y = (v - 0.5) / s + 0.5;
  const outer = inRoundRect(x, y, 0.06, 0.14, 0.94, 0.86, 0.12);
  const inner = inRoundRect(x, y, 0.14, 0.22, 0.86, 0.78, 0.05);
  if (outer && !inner) return WHITE;
  if (inner) {
    const sx = x - 0.66, sy = y - 0.4;
    if (sx * sx + sy * sy <= 0.075 * 0.075) return WHITE;
    if (inTriangle(x, y, [0.14, 0.78], [0.38, 0.46], [0.62, 0.78])) return WHITE;
    if (inTriangle(x, y, [0.44, 0.78], [0.64, 0.56], [0.86, 0.78])) return WHITE;
  }
  return bg;
}

function render(size, maskable) {
  const SS = 4; // 4×4 超取樣抗鋸齒
  const buf = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = sample((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size, maskable);
          const ca = c[3] / 255;
          r += c[0] * ca; g += c[1] * ca; b += c[2] * ca; a += ca;
        }
      }
      const i = (py * size + px) * 4;
      buf[i] = a ? Math.round(r / a) : 0;
      buf[i + 1] = a ? Math.round(g / a) : 0;
      buf[i + 2] = a ? Math.round(b / a) : 0;
      buf[i + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return encodePng(size, size, buf);
}

const outDir = new URL('../public/icons/', import.meta.url);
mkdirSync(outDir, { recursive: true });
writeFileSync(new URL('icon-192.png', outDir), render(192, false));
writeFileSync(new URL('icon-512.png', outDir), render(512, false));
writeFileSync(new URL('icon-maskable-512.png', outDir), render(512, true));
console.log('已產生 public/icons/icon-192.png、icon-512.png、icon-maskable-512.png');
