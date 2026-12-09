// GET /img/orig/:id  原圖（保持原始格式，GIF 仍是動圖）
import { serveObject } from '../../../lib/r2.js';
import { ID_RE, origKey } from '../../../lib/memes.js';

export function onRequestGet({ request, env, params }) {
  if (!ID_RE.test(params.id)) return new Response('Not found', { status: 404 });
  return serveObject(request, env, origKey(params.id));
}
