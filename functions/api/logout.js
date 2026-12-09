// POST /api/logout：清除 session cookie
import { clearSessionCookie } from '../../lib/auth.js';
import { json } from '../../lib/http.js';

export function onRequestPost() {
  return json({ ok: true }, { headers: { 'Set-Cookie': clearSessionCookie() } });
}
