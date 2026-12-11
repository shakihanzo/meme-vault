// POST /api/emotions  新增自訂情緒  body: { emoji, name }
import { json, error } from '../../../lib/http.js';
import {
  MAX_CUSTOM_EMOTIONS, MAX_EMOJI_LEN, cleanEmoji, cleanEmotionName, listCustomEmotions, nameTaken,
} from '../../../lib/emotions.js';

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return error(400, 'JSON 格式錯誤');
  }
  const emoji = cleanEmoji(body?.emoji);
  const name = cleanEmotionName(body?.name);
  if (!emoji) return error(400, '請輸入 emoji');
  if (emoji.length > MAX_EMOJI_LEN) return error(400, 'emoji 太長了，請只放一個 emoji');
  if (!name) return error(400, '請輸入情緒名稱');
  if (await nameTaken(env, name)) return error(409, `已經有「${name}」這個情緒了`);

  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM custom_emotions').first();
  if (n >= MAX_CUSTOM_EMOTIONS) return error(400, `自訂情緒最多 ${MAX_CUSTOM_EMOTIONS} 個`);

  await env.DB.prepare('INSERT INTO custom_emotions (name, emoji, created_at) VALUES (?1, ?2, ?3)')
    .bind(name, emoji, Date.now())
    .run();
  return json({ emotion: { name, emoji }, customEmotions: await listCustomEmotions(env) }, { status: 201 });
}
