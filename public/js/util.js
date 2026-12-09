// 共用小工具

export const $ = (sel, root = document) => root.querySelector(sel);

// 建立 DOM 元素；文字一律用 text node，不使用 innerHTML（避免 XSS）
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

// 以十進位顯示（與 9 GB 上限的計算方式一致）
export function formatBytes(n) {
  if (!Number.isFinite(n) || n < 1000) return `${Math.max(0, n | 0)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = -1;
  do {
    v /= 1000;
    i++;
  } while (v >= 1000 && i < units.length - 1);
  return `${v.toFixed(v < 10 ? 2 : v < 100 ? 1 : 0)} ${units[i]}`;
}

let toastTimer;
export function toast(message, ms = 2800) {
  const t = $('#toast');
  t.textContent = message;
  // 重新 show 才會排到 top layer 最上面（蓋過已開啟的 dialog）
  try { t.hidePopover(); } catch { /* 尚未顯示 */ }
  try { t.showPopover(); } catch { /* 不支援 popover */ }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    try { t.hidePopover(); } catch { /* ignore */ }
  }, ms);
}

export function jsonToB64url(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };

// 依檔案開頭的 magic bytes 判斷真正格式（不信任副檔名）
export async function sniffImageType(file) {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

// 確保檔名的副檔名與實際格式一致
export function ensureExt(name, mime) {
  const ext = EXT[mime];
  const base = (name || 'meme').trim() || 'meme';
  const re = ext === 'jpg' ? /\.jpe?g$/i : new RegExp(`\\.${ext}$`, 'i');
  return re.test(base) ? base : `${base.replace(/\.[a-z0-9]{1,5}$/i, '')}.${ext}`;
}
