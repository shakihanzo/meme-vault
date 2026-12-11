// 情緒標籤：內建 12 種＋使用者自訂的情緒（emoji＋名稱，存在伺服器，各裝置共用）。
// 上傳或編輯時手動選（可複選，也可以都不選）。每張圖的 emotions 欄位存的是「名稱」，跟一般標籤分開。
// 篩選時只要符合任一個選取的情緒就顯示（OR）。
//
// 內建 emoji 都選 2018 年以前就有的，Windows 10 與舊版 Android 也能正常顯示。
// 內建名稱要和後端 lib/emotions.js 的 BUILTIN_EMOTION_NAMES 一致。
import { el } from './util.js';

export const BUILTIN_EMOTIONS = [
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

let custom = []; // [{ id, name, emoji }]，伺服器給的順序（建立順序）
let emojiMap = new Map();
const pickers = new Set(); // 目前畫面上的情緒選擇器，自訂情緒變動時一起更新
let addHandler = null;

export const allEmotions = () => [...BUILTIN_EMOTIONS, ...custom];
export const customEmotions = () => custom;
export const emojiOf = (name) => emojiMap.get(name) || '';

function rebuildMap() {
  emojiMap = new Map(allEmotions().map((e) => [e.name, e.emoji]));
}
rebuildMap();

// 依選單順序排列（內建在前、自訂依建立順序；不認得的名稱放最後，保留不丟）
export function sortEmotions(names) {
  const order = new Map(allEmotions().map((e, i) => [e.name, i]));
  const rank = (n) => order.get(n) ?? Infinity;
  return [...names].sort((a, b) => rank(a) - rank(b));
}

// 更新自訂情緒清單；renamed = { from, to } 時，畫面上已選的舊名稱一起改成新名稱
export function setCustomEmotions(list, { renamed = null } = {}) {
  custom = (list || []).map(({ id, name, emoji }) => ({ id, name, emoji }));
  rebuildMap();
  for (const p of pickers) {
    if (!p.root.isConnected) pickers.delete(p); // 已經從畫面移除（例如刪掉的上傳項目）
    else p.rebuild(renamed);
  }
}

// 「＋ 自訂」按鈕被按下時要做的事（由 app.js 設定：打開自訂情緒視窗）
export function onAddRequest(fn) {
  addHandler = fn;
}

// 情緒切換按鈕（可複選）。篩選選單、編輯、上傳共用。
export function emotionPicker({ selected = [], onChange = null } = {}) {
  const chosen = new Set(selected);
  const root = el('div', { class: 'emo-pick', role: 'group', 'aria-label': '情緒' });
  let buttons = [];
  let disabled = false;

  const render = () => {
    for (const b of buttons) {
      if (b.dataset.emo) b.setAttribute('aria-pressed', String(chosen.has(b.dataset.emo)));
      b.disabled = disabled;
    }
  };
  const emit = () => onChange?.(picker.get());

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.classList.contains('emo-add')) {
      addHandler?.(picker);
      return;
    }
    const name = b.dataset.emo;
    if (chosen.has(name)) chosen.delete(name);
    else chosen.add(name);
    render();
    emit();
  });

  const picker = {
    root,
    get: () => sortEmotions(chosen),
    set(list) {
      chosen.clear();
      for (const n of list) chosen.add(n);
      render();
    },
    select(name) {
      if (chosen.has(name)) return;
      chosen.add(name);
      render();
      emit();
    },
    setDisabled(d) {
      disabled = d;
      render();
    },
    rebuild(renamed = null) {
      let changed = false;
      if (renamed && chosen.delete(renamed.from)) {
        chosen.add(renamed.to);
        changed = true;
      }
      const names = new Set(allEmotions().map((e) => e.name));
      for (const n of [...chosen]) {
        if (!names.has(n)) {
          chosen.delete(n); // 被刪除的自訂情緒
          changed = true;
        }
      }
      buttons = allEmotions().map(({ name, emoji }) =>
        el('button', { type: 'button', class: 'emo-opt', 'aria-pressed': 'false', dataset: { emo: name } },
          el('span', { class: 'emo-icon', 'aria-hidden': 'true' }, emoji),
          el('span', { class: 'emo-name' }, name)));
      buttons.push(el('button', { type: 'button', class: 'emo-opt emo-add', 'aria-label': '新增自訂情緒' },
        el('span', { class: 'emo-icon', 'aria-hidden': 'true' }, '＋'),
        el('span', { class: 'emo-name' }, '自訂')));
      root.replaceChildren(...buttons);
      render();
      if (changed) emit();
    },
  };
  picker.rebuild();
  pickers.add(picker);
  return picker;
}
