// GET /api/memes/:id/link  取得這張圖的公開分享連結（簽章只有伺服器算得出來）
import { json, error } from '../../../../lib/http.js';
import { ID_RE } from '../../../../lib/memes.js';
import { sharePath } from '../../../../lib/share.js';

export async function onRequestGet({ request, env, params }) {
  const id = params.id;
  if (!ID_RE.test(id)) return error(404, '找不到這張梗圖');
  const row = await env.DB.prepare('SELECT mime FROM memes WHERE id = ?1').bind(id).first();
  if (!row) return error(404, '找不到這張梗圖');
  return json({ url: new URL(await sharePath(env, id, row.mime), request.url).href });
}
