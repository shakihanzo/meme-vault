// GET  /api/memes  取得全部梗圖 metadata（新到舊）、目前用量與自訂情緒清單
// POST /api/memes  上傳原圖
//   - body：原始檔案位元組（直接串流寫入 R2，不解析 multipart，幾乎不耗 CPU）
//   - Content-Type：圖片 MIME
//   - Content-Length：檔案大小（瀏覽器送 Blob 時會自動帶）
//   - X-Meme-Meta：base64url(JSON{ filename, description, tags, emotions, width, height, thumbSize })
import { json, error } from '../../../lib/http.js';
import { b64urlToUtf8 } from '../../../lib/encoding.js';
import {
  ALLOWED_MIME, CAPACITY_LIMIT, COLUMNS, MAX_THUMB_BYTES,
  rowToMeme, cleanDescription, cleanFilename, normalizeTags, normalizeEmotions, contentDisposition, optInt,
  getUsage, reserveUsage, adjustUsageStmt, origKey,
} from '../../../lib/memes.js';
import { listCustomEmotions } from '../../../lib/emotions.js';

export async function onRequestGet({ env }) {
  const [list, usage, customEmotions] = await Promise.all([
    env.DB.prepare(`SELECT ${COLUMNS} FROM memes ORDER BY created_at DESC`).all(),
    getUsage(env),
    listCustomEmotions(env),
  ]);
  return json({ memes: list.results.map(rowToMeme), usage, customEmotions });
}

export async function onRequestPost({ request, env }) {
  const mime = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  const ext = ALLOWED_MIME[mime];
  if (!ext) return error(415, `不支援的檔案類型：${mime || '未知'}（只接受 JPG、PNG、GIF、WebP）`);

  const size = Number(request.headers.get('Content-Length'));
  if (!Number.isSafeInteger(size) || size <= 0) return error(411, '缺少檔案大小（Content-Length）');

  let meta;
  try {
    meta = JSON.parse(b64urlToUtf8(request.headers.get('X-Meme-Meta') || ''));
  } catch {
    return error(400, '上傳資料（X-Meme-Meta）格式錯誤');
  }
  const thumbSize = optInt(meta.thumbSize, 0, MAX_THUMB_BYTES) ?? 0;
  const filename = cleanFilename(meta.filename, ext);
  const description = cleanDescription(meta.description);
  const tags = normalizeTags(meta.tags);
  const emotions = normalizeEmotions(meta.emotions);
  const width = optInt(meta.width, 1, 100000);
  const height = optInt(meta.height, 1, 100000);

  // 1) 先預留容量（原圖 + 縮圖）；超過 9 GB 直接拒絕，不寫 R2
  const reserved = size + thumbSize;
  if (!(await reserveUsage(env, reserved))) {
    const usage = await getUsage(env);
    return error(413, `容量不足：目前已用 ${(usage.used / 1e9).toFixed(2)} GB，加上這張會超過 ${CAPACITY_LIMIT / 1e9} GB 上限`, {
      usage,
      required: reserved,
    });
  }

  // 2) 串流寫入 R2，再寫 D1；任何一步失敗都回滾
  const id = crypto.randomUUID();
  let stored = false;
  try {
    const obj = await env.BUCKET.put(origKey(id), request.body, {
      httpMetadata: { contentType: mime, contentDisposition: contentDisposition(filename) },
    });
    stored = true;
    const now = Date.now();
    const stmts = [
      env.DB.prepare(
        `INSERT INTO memes (id, description, tags, emotions, filename, mime, orig_size, thumb_size, thumb_v, width, height, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?11, ?4, ?5, ?6, ?7, 0, ?8, ?9, ?10, ?10)`
      ).bind(id, description, JSON.stringify(tags), filename, mime, obj.size, thumbSize, width, height, now, JSON.stringify(emotions)),
    ];
    if (obj.size !== size) stmts.push(adjustUsageStmt(env, obj.size - size)); // 理論上不會發生，保險
    await env.DB.batch(stmts);
    const row = await env.DB.prepare(`SELECT ${COLUMNS} FROM memes WHERE id = ?1`).bind(id).first();
    return json({ meme: rowToMeme(row), usage: await getUsage(env) }, { status: 201 });
  } catch (e) {
    if (stored) await env.BUCKET.delete(origKey(id)).catch(() => {});
    await adjustUsageStmt(env, -reserved).run().catch(() => {});
    throw e;
  }
}
