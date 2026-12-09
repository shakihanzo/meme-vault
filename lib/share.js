// 分享連結：不用登入、但猜不到的單張圖片網址
//
// 網址格式：/s/<id>.<簽章>.<副檔名>
// 簽章 = HMAC-SHA256(SHARE_SECRET，"share:v1:<id>") 的前 16 bytes（base64url 22 字元）
// - 每個連結只能看到那一張原圖，看不到其他圖或列表
// - 副檔名只是給 Discord 等 App 判斷格式用，不在簽章內
// - 想讓所有分享連結失效：設定（或更換）secret SHARE_SECRET；
//   沒設定時沿用 SESSION_SECRET（那樣換 SESSION_SECRET 會同時登出所有裝置）

import { bytesToB64url } from './encoding.js';
import { ALLOWED_MIME } from './memes.js';

const enc = new TextEncoder();
const SIG_BYTES = 16;
export const SHARE_NAME_RE = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{22})\.(jpg|png|gif|webp)$/;

export function shareSecret(env) {
  return env.SHARE_SECRET || env.SESSION_SECRET || null;
}

async function shareSig(env, id) {
  const key = await crypto.subtle.importKey('raw', enc.encode(shareSecret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(`share:v1:${id}`));
  return bytesToB64url(new Uint8Array(mac).slice(0, SIG_BYTES));
}

export async function sharePath(env, id, mime) {
  return `/s/${id}.${await shareSig(env, id)}.${ALLOWED_MIME[mime] || 'jpg'}`;
}

// 逐字元比較，時間與內容無關（防時序攻擊）
export async function verifyShareSig(env, id, sig) {
  const expected = await shareSig(env, id);
  let diff = expected.length ^ sig.length;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}
