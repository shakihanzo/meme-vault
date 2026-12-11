// 情緒標籤：固定 12 種，上傳或編輯時手動選（可複選，也可以都不選）。
// 資料存在每張圖的 emotions 欄位（存的是名稱），跟一般標籤分開。
// 篩選時只要符合任一個選取的情緒就顯示（OR）。
//
// emoji 都選 2018 年以前就有的，Windows 10 與舊版 Android 也能正常顯示。
// 改名稱會讓舊資料對不上；只改 emoji 不影響資料。
import { el } from './util.js';

export const EMOTIONS = [
  { name: '開心', emoji: '😄' },
  { name: '好笑', emoji: '🤣' },
  { name: '生氣', emoji: '😡' },
  { name: '難過', emoji: '😢' },
  { name: '驚訝', emoji: '😲' },
  { name: '疑惑', emoji: '🤔' },
  { name: '害怕', emoji: '😱' },
  { name: '嫌棄', emoji: '🙄' },
  { name: '尷尬', emoji: '😅' },
  { name: '無奈', emoji: '🙃' },
  { name: '溫暖', emoji: '🥰' },
  { name: '挑釁', emoji: '😏' },
];

const EMOJI = new Map(EMOTIONS.map((e) => [e.name, e.emoji]));
export const emojiOf = (name) => EMOJI.get(name) || '';

// 依固定順序排列（不認得的名稱放最後，保留不丟）
export function sortEmotions(names) {
  const order = (n) => {
    const i = EMOTIONS.findIndex((e) => e.name === n);
    return i < 0 ? EMOTIONS.length : i;
  };
  return [...names].sort((a, b) => order(a) - order(b));
}

// 12 個情緒切換按鈕（可複選）。篩選選單、編輯、上傳共用。
export function emotionPicker({ selected = [], onChange = null } = {}) {
  const chosen = new Set(selected);
  const buttons = EMOTIONS.map(({ name, emoji }) =>
    el('button', { type: 'button', class: 'emo-opt', 'aria-pressed': 'false', dataset: { emo: name } },
      el('span', { class: 'emo-icon', 'aria-hidden': 'true' }, emoji),
      el('span', { class: 'emo-name' }, name)));
  const root = el('div', { class: 'emo-pick', role: 'group', 'aria-label': '情緒' }, buttons);

  const render = () => {
    for (const b of buttons) b.setAttribute('aria-pressed', String(chosen.has(b.dataset.emo)));
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('.emo-opt');
    if (!b || b.disabled) return;
    const name = b.dataset.emo;
    if (chosen.has(name)) chosen.delete(name);
    else chosen.add(name);
    render();
    onChange?.(picker.get());
  });

  const picker = {
    root,
    get: () => sortEmotions(chosen),
    set(list) {
      chosen.clear();
      for (const n of list) chosen.add(n);
      render();
    },
    setDisabled(disabled) {
      for (const b of buttons) b.disabled = disabled;
    },
  };
  render();
  return picker;
}
