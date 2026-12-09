// PUT /api/memes/:id/thumb  上傳（或重建）縮圖，body 為縮圖位元組
import { json, error } from '../../../../lib/http.js';
import { ID_RE, THUMB_MIME, MAX_THUMB_BYTES, thumbKey, getUsage, adjustUsageStmt } from '../../../../lib/memes.js';

export async function onRequestPut({ request, env, params }) {
  const id = params.id;
  if (!ID_RE.test(id)) return error(404, '找不到這張梗圖');

  const mime = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (!THUMB_MIME.has(mime)) return error(415, `縮圖格式不支援：${mime || '未知'}`);

  const size = Number(request.headers.get('Content-Length'));
  if (!Number.isSafeInteger(size) || size <= 0) return error(411, '缺少縮圖大小');
  if (size > MAX_THUMB_BYTES) return error(413, '縮圖太大');

  const row = await env.DB.prepare('SELECT thumb_size FROM memes WHERE id = ?1').bind(id).first();
  if (!row) return error(404, '找不到這張梗圖');

  const obj = await env.BUCKET.put(thumbKey(id), request.body, { httpMetadata: { contentType: mime } });
  const thumbV = Date.now();
  // 上傳原圖時已用預估大小預留，這裡只補差額
  await env.DB.batch([
    env.DB.prepare('UPDATE memes SET thumb_size = ?1, thumb_v = ?2 WHERE id = ?3').bind(obj.size, thumbV, id),
    adjustUsageStmt(env, obj.size - row.thumb_size),
  ]);
  return json({ thumbSize: obj.size, thumbV, usage: await getUsage(env) });
}
