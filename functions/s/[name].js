// GET /s/<id>.<簽章>.<副檔名>  公開分享連結（不需登入）
// 貼到 Discord 等 App 時，對方伺服器會來抓這個網址，抓到原始 GIF 就會顯示成動圖。
import { serveObject } from '../../lib/r2.js';
import { ID_RE, origKey } from '../../lib/memes.js';
import { SHARE_NAME_RE, shareSecret, verifyShareSig } from '../../lib/share.js';

const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });

export async function onRequest({ request, env, params }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  if (!env.BUCKET || !shareSecret(env)) return new Response('Server not configured', { status: 500 });

  const m = SHARE_NAME_RE.exec(params.name || '');
  if (!m || !ID_RE.test(m[1])) return notFound();
  if (!(await verifyShareSig(env, m[1], m[2]))) return notFound();

  const res = await serveObject(request, env, origKey(m[1]), {
    cacheControl: 'public, max-age=86400',
    head: request.method === 'HEAD',
  });
  res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  res.headers.set('Referrer-Policy', 'no-referrer');
  return res;
}
