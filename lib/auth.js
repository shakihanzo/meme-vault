// 單一密碼登入 + HMAC 簽章 session cookie（無伺服器端 session 狀態）
//
// token 格式：v1.<到期 Unix 秒>.<HMAC-SHA256(SESSION_SECRET, "v1.<到期>") 的 base64url>
// 想讓所有裝置立刻登出：換一個 SESSION_SECRET 即可。

import { bytesToB64url, b64urlToBytes } from './encoding.js';

const COOKIE_NAME = 'mv_session';
const SESSION_DAYS = 400;        // Chrome 允許的 cookie 最長期限
const RENEW_WITHIN_DAYS = 30;    // 剩不到 30 天時自動續期
const DAY = 86400;
const enc = new TextEncoder();

export function configProblem(env) {
  if (!env.APP_PASSWORD) return '伺服器尚未設定 APP_PASSWORD';
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return '伺服器尚未設定 SESSION_SECRET（至少 32 個字元）';
  if (!env.DB) return '尚未綁定 D1 資料庫（binding 名稱：DB）';
  if (!env.BUCKET) return '尚未綁定 R2 bucket（binding 名稱：BUCKET）';
  return null;
}

function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

// 先把兩邊都做 HMAC 再逐位元組比較，比較時間與輸入內容無關（防時序攻擊）
export async function checkPassword(env, input) {
  const key = await hmacKey(env.SESSION_SECRET);
  const [a, b] = await Promise.all([
    crypto.subtle.sign('HMAC', key, enc.encode(`pw:${input}`)),
    crypto.subtle.sign('HMAC', key, enc.encode(`pw:${env.APP_PASSWORD}`)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function createSessionCookie(env) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * DAY;
  const payload = `v1.${exp}`;
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env.SESSION_SECRET), enc.encode(payload));
  const token = `${payload}.${bytesToB64url(sig)}`;
  return `${COOKIE_NAME}=${token}; Path=/; Max-Age=${SESSION_DAYS * DAY}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

function readCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

// 驗證成功回傳 { shouldRenew }，失敗回傳 null
export async function verifySession(request, env) {
  const token = readCookie(request, COOKIE_NAME);
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const exp = Number(parts[1]);
  const now = Date.now() / 1000;
  if (!Number.isSafeInteger(exp) || exp <= now) return null;
  let sig;
  try {
    sig = b64urlToBytes(parts[2]);
  } catch {
    return null;
  }
  // crypto.subtle.verify 本身就是常數時間比較
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(env.SESSION_SECRET), sig, enc.encode(`v1.${parts[1]}`));
  if (!ok) return null;
  return { shouldRenew: exp - now < RENEW_WITHIN_DAYS * DAY };
}
