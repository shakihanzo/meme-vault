// POST /api/login  { password }
// 同一個 IP 在 15 分鐘內失敗 5 次就暫時鎖住
import { checkPassword, createSessionCookie } from '../../lib/auth.js';
import { json, error } from '../../lib/http.js';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;

export async function onRequestPost({ request, env }) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const now = Date.now();

  const row = await env.DB.prepare('SELECT fail_count, window_start FROM login_attempts WHERE ip = ?1').bind(ip).first();
  if (row && now - row.window_start < WINDOW_MS && row.fail_count >= MAX_FAILS) {
    const retrySec = Math.ceil((row.window_start + WINDOW_MS - now) / 1000);
    return error(429, `嘗試次數過多，請 ${Math.ceil(retrySec / 60)} 分鐘後再試`, {}, { 'Retry-After': String(retrySec) });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return error(400, '請求格式錯誤');
  }

  const ok = typeof body?.password === 'string' && (await checkPassword(env, body.password));
  if (!ok) {
    // 視窗過期就從 1 重新計算，否則累加（SET 內的欄位都讀取更新前的值）
    await env.DB.prepare(
      `INSERT INTO login_attempts (ip, fail_count, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT(ip) DO UPDATE SET
         fail_count   = CASE WHEN ?2 - window_start >= ?3 THEN 1  ELSE fail_count + 1 END,
         window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start   END`
    )
      .bind(ip, now, WINDOW_MS)
      .run();
    return error(401, '密碼錯誤');
  }

  await env.DB.batch([
    env.DB.prepare('DELETE FROM login_attempts WHERE ip = ?1').bind(ip),
    env.DB.prepare('DELETE FROM login_attempts WHERE window_start < ?1').bind(now - 86400000),
  ]);
  return json({ ok: true }, { headers: { 'Set-Cookie': await createSessionCookie(env) } });
}
