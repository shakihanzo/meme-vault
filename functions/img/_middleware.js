// 所有 /img/* 圖片請求都必須先通過登入驗證
import { configProblem, verifySession } from '../../lib/auth.js';

export async function onRequest({ request, env, next }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405 });
  }
  const problem = configProblem(env);
  if (problem) return new Response(problem, { status: 500 });
  if (!(await verifySession(request, env))) {
    return new Response('Unauthorized', { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  return next();
}
