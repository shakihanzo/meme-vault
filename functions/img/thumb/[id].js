// GET /img/thumb/:id  縮圖（webp）
import { serveObject } from '../../../lib/r2.js';
import { ID_RE, thumbKey } from '../../../lib/memes.js';

export function onRequestGet({ request, env, params }) {
  if (!ID_RE.test(params.id)) return new Response('Not found', { status: 404 });
  return serveObject(request, env, thumbKey(params.id));
}
