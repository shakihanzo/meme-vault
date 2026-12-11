// 自訂情緒（內建 12 種寫在前端 public/js/emotions.js；這裡只需要名稱，用來檢查不可重複）
import { MAX_EMOTION_LEN } from './memes.js';

// 必須和 public/js/emotions.js 的 EMOTIONS 名稱一致
export const BUILTIN_EMOTION_NAMES = ['開心', '好笑', '生氣', '難過', '驚訝', '疑惑', '害怕', '嫌棄', '尷尬', '無奈', '溫暖', '挑釁'];

export const MAX_CUSTOM_EMOTIONS = 50;
export const MAX_EMOJI_LEN = 16; // 組合型 emoji（例如膚色、家庭）會由多個字元組成，所以放寬一點

export const cleanEmotionName = (s) => (typeof s === 'string' ? s.trim().slice(0, MAX_EMOTION_LEN) : '');
export const cleanEmoji = (s) => (typeof s === 'string' ? s.trim() : '');

export async function listCustomEmotions(env) {
  const { results } = await env.DB.prepare('SELECT id, name, emoji FROM custom_emotions ORDER BY created_at, id').all();
  return results;
}

// 名稱是否已被內建或其他自訂情緒使用（exceptId：改名時排除自己）
export async function nameTaken(env, name, exceptId = null) {
  if (BUILTIN_EMOTION_NAMES.includes(name)) return true;
  const row = await env.DB.prepare('SELECT id FROM custom_emotions WHERE name = ?1 AND id IS NOT ?2').bind(name, exceptId).first();
  return !!row;
}

// 把所有圖的 emotions 陣列裡的 oldName 改成 newName（newName 為 null 時刪除）
export function renameInMemesStmt(env, oldName, newName) {
  const pick = newName === null
    ? 'SELECT json_group_array(value) FROM json_each(memes.emotions) WHERE value <> ?1'
    : 'SELECT json_group_array(CASE WHEN value = ?1 THEN ?2 ELSE value END) FROM json_each(memes.emotions)';
  return env.DB.prepare(
    `UPDATE memes SET emotions = (${pick})
     WHERE EXISTS (SELECT 1 FROM json_each(memes.emotions) WHERE value = ?1)`
  ).bind(...(newName === null ? [oldName] : [oldName, newName]));
}
