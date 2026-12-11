// PATCH  /api/emotions/:id  修改自訂情緒的 emoji 或名稱  body: { emoji?, name? }
//        改名時，所有標了舊名稱的圖會一起改成新名稱。
// DELETE /api/emotions/:id  刪除自訂情緒，並從所有圖移除這個情緒（圖本身不會被刪）。
import { json, error } from '../../../lib/http.js';
import {
  MAX_EMOJI_LEN, cleanEmoji, cleanEmotionName, listCustomEmotions, nameTaken, renameInMemesStmt,
} from '../../../lib/emotions.js';

const NOT_FOUND = '找不到這個自訂情緒';

async function load(env, params) {
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return env.DB.prepare('SELECT id, name, emoji FROM custom_emotions WHERE id = ?1').bind(id).first();
}

export async function onRequestPatch({ request, env, params }) {
  const cur = await load(env, params);
  if (!cur) return error(404, NOT_FOUND);
  let body;
  try {
    body = await request.json();
  } catch {
    return error(400, 'JSON 格式錯誤');
  }
  const emoji = body && 'emoji' in body ? cleanEmoji(body.emoji) : cur.emoji;
  const name = body && 'name' in body ? cleanEmotionName(body.name) : cur.name;
  if (!emoji) return error(400, '請輸入 emoji');
  if (emoji.length > MAX_EMOJI_LEN) return error(400, 'emoji 太長了，請只放一個 emoji');
  if (!name) return error(400, '請輸入情緒名稱');
  if (name !== cur.name && (await nameTaken(env, name, cur.id))) return error(409, `已經有「${name}」這個情緒了`);

  const stmts = [env.DB.prepare('UPDATE custom_emotions SET name = ?1, emoji = ?2 WHERE id = ?3').bind(name, emoji, cur.id)];
  if (name !== cur.name) stmts.push(renameInMemesStmt(env, cur.name, name));
  const results = await env.DB.batch(stmts); // batch 是同一個交易：全部成功或全部不做
  return json({
    renamed: name !== cur.name ? { from: cur.name, to: name } : null,
    affected: results[1]?.meta.changes ?? 0,
    customEmotions: await listCustomEmotions(env),
  });
}

export async function onRequestDelete({ env, params }) {
  const cur = await load(env, params);
  if (!cur) return error(404, NOT_FOUND);
  const results = await env.DB.batch([
    renameInMemesStmt(env, cur.name, null),
    env.DB.prepare('DELETE FROM custom_emotions WHERE id = ?1').bind(cur.id),
  ]);
  return json({ removed: cur.name, affected: results[0].meta.changes, customEmotions: await listCustomEmotions(env) });
}
