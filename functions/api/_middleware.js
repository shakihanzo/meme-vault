// 所有 /api/* 請求的共同關卡：設定檢查 → 同源檢查 → 登入驗證 → 自動續期 → 錯誤處理
import { configProblem, verifySession, createSessionCookie } from '../../lib/auth.js';
import { error, isSameOrigin } from '../../lib/http.js';

const PUBLIC_PATHS = new Set(['/api/login', '/api/logout']);

export async function onRequest({ request, env, next }) {
  try {
    const problem = configProblem(env);
    if (problem) return error(500, problem);

    if (request.method !== 'GET' && request.method !== 'HEAD' && !isSameOrigin(request)) {
      return error(403, '拒絕跨來源請求');
    }

    const { pathname } = new URL(request.url);
    if (PUBLIC_PATHS.has(pathname)) return await next();

    const session = await verifySession(request, env);
    if (!session) return error(401, '請先登入');

    const res = await next();
    if (!session.shouldRenew) return res;

    // cookie 快到期時，順便在這次回應發一張新的（滑動續期）
    const renewed = new Response(res.body, res);
    renewed.headers.append('Set-Cookie', await createSessionCookie(env));
    return renewed;
  } catch (e) {
    console.error(e);
    return error(500, `伺服器錯誤：${e?.message || e}`);
  }
}
