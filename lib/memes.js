// 梗圖相關常數、資料清理與容量計算

// 9 GB 用十進位計算（9×10⁹ bytes），比 9 GiB 更保守，留足空間給 R2 的 10 GB 免費額度
export const CAPACITY_LIMIT = 9_000_000_000;

export const ALLOWED_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
};
export const THUMB_MIME = new Set(['image/webp', 'image/jpeg', 'image/png']);
export const MAX_THUMB_BYTES = 2_000_000;

export const MAX_DESC = 2000;
export const MAX_TAGS = 50;
export const MAX_TAG_LEN = 50;

// 情緒標籤：前端從內建 12 種＋自訂情緒裡選（public/js/emotions.js、custom_emotions 表）。
// 後端只做基本清理，不檢查名稱是否存在（自訂情緒刪除時會一併從圖上移除）。
export const MAX_EMOTIONS = 20; // 每張圖最多幾個情緒
export const MAX_EMOTION_LEN = 10;

export const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const origKey = (id) => `orig/${id}`;
export const thumbKey = (id) => `thumb/${id}`;

export const COLUMNS =
  'id, description, tags, emotions, filename, mime, orig_size, thumb_size, thumb_v, width, height, created_at, updated_at';

// 壞掉的 JSON 當作空陣列
function parseList(s) {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function rowToMeme(r) {
  return {
    id: r.id,
    description: r.description,
    tags: parseList(r.tags),
    emotions: parseList(r.emotions),
    filename: r.filename,
    mime: r.mime,
    size: r.orig_size,
    thumbSize: r.thumb_size,
    thumbV: r.thumb_v,
    width: r.width,
    height: r.height,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function cleanDescription(s) {
  return typeof s === 'string' ? s.trim().slice(0, MAX_DESC) : '';
}

// 去頭尾空白與開頭的 #；內部空白換成 _；同一張圖內不分大小寫去重；保留原本大小寫
export function normalizeTags(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const t = raw.trim().replace(/^#+/, '').replace(/\s+/g, '_').slice(0, MAX_TAG_LEN);
    if (!t) continue;
    const key = t.normalize('NFKC').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

// 情緒：去頭尾空白、去重，最多 12 個
export function normalizeEmotions(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const e = raw.trim().slice(0, MAX_EMOTION_LEN);
    if (e && !out.includes(e)) out.push(e);
    if (out.length >= MAX_EMOTIONS) break;
  }
  return out;
}

// 只保留檔名本身，並確保副檔名與實際格式一致（分享時對方 App 常依副檔名判斷格式）
export function cleanFilename(name, ext) {
  let n = typeof name === 'string' ? name : '';
  n = n.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f"]/g, '').trim().slice(0, 150);
  if (!n) n = 'meme';
  const extRe = ext === 'jpg' ? /\.jpe?g$/i : new RegExp(`\\.${ext}$`, 'i');
  if (!extRe.test(n)) n = `${n.replace(/\.[a-z0-9]{1,5}$/i, '')}.${ext}`;
  return n;
}

export function contentDisposition(filename) {
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `inline; filename*=UTF-8''${encoded}`;
}

export function optInt(v, min, max) {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export async function getUsage(env) {
  const row = await env.DB.prepare('SELECT total_bytes FROM stats WHERE id = 1').first();
  return { used: row?.total_bytes ?? 0, limit: CAPACITY_LIMIT };
}

// 原子預留容量：只有「加上去之後仍不超過上限」才會更新成功
export async function reserveUsage(env, bytes) {
  const r = await env.DB.prepare('UPDATE stats SET total_bytes = total_bytes + ?1 WHERE id = 1 AND total_bytes + ?1 <= ?2')
    .bind(bytes, CAPACITY_LIMIT)
    .run();
  return r.meta.changes === 1;
}

export function adjustUsageStmt(env, delta) {
  return env.DB.prepare('UPDATE stats SET total_bytes = MAX(0, total_bytes + ?1) WHERE id = 1').bind(delta);
}
