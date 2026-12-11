// PATCH  /api/memes/:id  修改描述／標籤／情緒  body: { description?, tags?, emotions? }
// DELETE /api/memes/:id  刪除 R2 原圖與縮圖、D1 資料，並扣回用量
import { json, error } from '../../../../lib/http.js';
import {
  ID_RE, COLUMNS, rowToMeme, cleanDescription, normalizeTags, normalizeEmotions,
  origKey, thumbKey, getUsage, adjustUsageStmt,
} from '../../../../lib/memes.js';

const NOT_FOUND = '找不到這張梗圖';

export async function onRequestPatch({ request, env, params }) {
  const id = params.id;
  if (!ID_RE.test(id)) return error(404, NOT_FOUND);

  let body;
  try {
    body = await request.json();
  } catch {
    return error(400, 'JSON 格式錯誤');
  }

  const sets = [];
  const binds = [];
  if (body && 'description' in body) {
    sets.push('description = ?');
    binds.push(cleanDescription(body.description));
  }
  if (body && 'tags' in body) {
    sets.push('tags = ?');
    binds.push(JSON.stringify(normalizeTags(body.tags)));
  }
  if (body && 'emotions' in body) {
    sets.push('emotions = ?');
    binds.push(JSON.stringify(normalizeEmotions(body.emotions)));
  }
  if (!sets.length) return error(400, '沒有要更新的欄位');
  sets.push('updated_at = ?');
  binds.push(Date.now());

  const row = await env.DB.prepare(`UPDATE memes SET ${sets.join(', ')} WHERE id = ? RETURNING ${COLUMNS}`)
    .bind(...binds, id)
    .first();
  if (!row) return error(404, NOT_FOUND);
  return json({ meme: rowToMeme(row) });
}

export async function onRequestDelete({ env, params }) {
  const id = params.id;
  if (!ID_RE.test(id)) return error(404, NOT_FOUND);

  const row = await env.DB.prepare('SELECT orig_size, thumb_size FROM memes WHERE id = ?1').bind(id).first();
  if (!row) return error(404, NOT_FOUND);

  // 先刪 R2（刪除是冪等的，失敗可直接重試），再刪 D1 並扣容量，避免留下沒被計入的孤兒檔案
  await env.BUCKET.delete([origKey(id), thumbKey(id)]);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM memes WHERE id = ?1').bind(id),
    adjustUsageStmt(env, -(row.orig_size + row.thumb_size)),
  ]);
  return json({ ok: true, usage: await getUsage(env) });
}
