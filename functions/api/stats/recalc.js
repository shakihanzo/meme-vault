// POST /api/stats/recalc  以 memes 表重新加總用量，修正 stats 可能的誤差
import { json } from '../../../lib/http.js';
import { getUsage } from '../../../lib/memes.js';

export async function onRequestPost({ env }) {
  const r = await env.DB.prepare('SELECT COALESCE(SUM(orig_size + thumb_size), 0) AS total FROM memes').first();
  await env.DB.prepare('UPDATE stats SET total_bytes = ?1 WHERE id = 1').bind(r.total).run();
  return json({ usage: await getUsage(env) });
}
