// 圖庫主程式
import { api, thumbUrl, origUrl } from './api.js';
import { buildIndex, parseQuery, matches, textWords, normalize } from './search.js';
import { makeThumbnail } from './image.js';
import { shareOrDownload, copyImage, copyText, downloadBlob, canCopyImage } from './media.js';
import { TagInput } from './tag-input.js';
import { emotionPicker, emojiOf, sortEmotions, setCustomEmotions, customEmotions, onAddRequest } from './emotions.js';
import { $, el, formatBytes, toast, sniffImageType, ensureExt, EXT } from './util.js';

// Cloudflare 免費方案單次請求 body 上限 100 MB（平台限制，不是本程式的限制）
const MAX_REQUEST_BYTES = 100 * 1000 * 1000;

const state = {
  memes: [],            // 依上傳時間新到舊
  byId: new Map(),
  cards: new Map(),     // id → 網格卡片 DOM
  usage: { used: 0, limit: 9e9 },
  fillQuery: null,      // 「補詞模式」要加成標籤的字詞
  emotions: new Set(),  // 情緒篩選：選取的情緒（符合任一個就顯示）
};

const searchInput = $('#search');
const grid = $('#grid');
const viewerDlg = $('#viewer');
const editorDlg = $('#editor');
const uploaderDlg = $('#uploader');
const menuDlg = $('#menu');

// ====================== 啟動與登入 ======================

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('Service worker 註冊失敗', e));
}
boot();

async function boot() {
  try {
    const data = await api.list();
    showApp();
    setData(data);
  } catch (e) {
    if (e.status === 401) showLogin();
    else {
      showApp();
      toast(`載入失敗：${e.message}`);
    }
  }
}

function showLogin() {
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  $('#app-view').hidden = true;
  $('#login-view').hidden = false;
  $('#login-password').focus();
}

function showApp() {
  $('#login-view').hidden = true;
  $('#app-view').hidden = false;
}

window.addEventListener('auth-expired', () => {
  if ($('#app-view').hidden) return; // 還沒進入主畫面（例如第一次開啟），不必提示
  toast('登入已失效，請重新登入');
  showLogin();
});

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter || $('#login-form button');
  btn.disabled = true;
  $('#login-error').textContent = '';
  try {
    await api.login($('#login-password').value);
    $('#login-password').value = '';
    await boot();
  } catch (err) {
    $('#login-error').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

// ====================== 資料與網格 ======================

function setData({ memes, usage, customEmotions: custom = [] }) {
  state.memes = memes;
  state.byId = new Map();
  for (const m of memes) {
    buildIndex(m);
    state.byId.set(m.id, m);
  }
  state.usage = usage;
  renderGrid();
  setCustomEmotions(custom);
  renderTags();
  applyFilter();
}

function renderGrid() {
  state.cards.clear();
  grid.replaceChildren(...state.memes.map((m) => {
    const card = el('div', { class: 'card', dataset: { id: m.id } });
    fillCard(card, m);
    state.cards.set(m.id, card);
    return card;
  }));
}

function fillCard(card, m) {
  card.classList.toggle('no-thumb', !m.thumbV);
  card.replaceChildren(...[
    // loading 必須在 src 之前設定，才會真的延遲載入
    m.thumbV ? el('img', { loading: 'lazy', decoding: 'async', src: thumbUrl(m), alt: m.description || m.filename }) : null,
    m.mime === 'image/gif' ? el('span', { class: 'badge' }, 'GIF') : null,
    el('button', { class: 'edit', type: 'button', 'aria-label': '編輯', dataset: { action: 'edit' } }, pencilIcon()),
  ].filter(Boolean));
}

// 單色線條鉛筆圖示（顏色跟隨文字色，不使用彩色表情符號）
function pencilIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({
    viewBox: '0 0 24 24', width: '15', height: '15', fill: 'none', stroke: 'currentColor',
    'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  })) svg.setAttribute(k, v);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M4 20h4L19 9a2.83 2.83 0 0 0-4-4L4 16v4z');
  svg.append(path);
  return svg;
}

function refreshCard(m) {
  const card = state.cards.get(m.id);
  if (card) fillCard(card, m);
}

function addMemeLocal(m) {
  buildIndex(m);
  state.memes.unshift(m);
  state.byId.set(m.id, m);
  const card = el('div', { class: 'card', dataset: { id: m.id } });
  fillCard(card, m);
  state.cards.set(m.id, card);
  grid.prepend(card);
  renderTags();
  applyFilter();
}

function removeMemeLocal(m) {
  state.memes = state.memes.filter((x) => x !== m);
  state.byId.delete(m.id);
  state.cards.get(m.id)?.remove();
  state.cards.delete(m.id);
  purgeThumbCache(m.id);
  renderTags();
  applyFilter();
}

async function purgeThumbCache(id) {
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open('thumbs');
    const reqs = await cache.keys();
    await Promise.all(reqs.filter((r) => new URL(r.url).pathname === `/img/thumb/${id}`).map((r) => cache.delete(r)));
  } catch { /* 快取清不掉不影響功能 */ }
}

grid.addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (!card || Date.now() < suppressClickUntil) return;
  if (e.target.closest('[data-action=edit]')) openEditor(card.dataset.id);
  else openViewer(card.dataset.id);
});

// ---------- 網格上直接複製原圖：手機長按、電腦右鍵 ----------

let lastPointerType = 'mouse';
let pendingLongPress = null; // 長按觸發後，等手指放開（使用者操作的當下）才寫入剪貼簿
let suppressClickUntil = 0;

grid.addEventListener('pointerdown', (e) => {
  lastPointerType = e.pointerType;
  if (pendingLongPress) clearLongPress();
}, { passive: true });

grid.addEventListener('contextmenu', (e) => {
  const card = e.target.closest('.card');
  const m = card && state.byId.get(card.dataset.id);
  if (!m) return;
  e.preventDefault(); // 不顯示瀏覽器內建選單（內建的「複製圖片」只會複製縮圖）
  const type = e.pointerType || lastPointerType;
  if (type === 'touch' || type === 'pen') {
    pendingLongPress = m;
    card.classList.add('pressed');
    navigator.vibrate?.(15);
  } else {
    openCardMenu(m, e.clientX, e.clientY, card);
  }
});

function clearLongPress() {
  if (pendingLongPress) state.cards.get(pendingLongPress.id)?.classList.remove('pressed');
  pendingLongPress = null;
}

function finishLongPress() {
  const m = pendingLongPress;
  if (!m) return;
  clearLongPress();
  suppressClickUntil = Date.now() + 700; // 放開手指後不要再打開檢視畫面
  copyMeme(m, fetchOriginal(m));
}
// touchend / pointerup 都算「使用者操作」，在這裡寫剪貼簿才會被瀏覽器允許
document.addEventListener('touchend', finishLongPress);
document.addEventListener('pointerup', finishLongPress);

// 電腦右鍵選單
const cardMenu = $('#card-menu');
let menuMeme = null;

function openCardMenu(m, x, y, card) {
  menuMeme = m;
  if (!x && !y) {
    // 用鍵盤選單鍵開啟時沒有滑鼠座標，改用卡片位置
    const r = card.getBoundingClientRect();
    x = r.left + 12;
    y = r.top + 12;
  }
  cardMenu.style.left = `${x}px`;
  cardMenu.style.top = `${y}px`;
  try { cardMenu.hidePopover(); } catch { /* 尚未開啟 */ }
  cardMenu.showPopover();
  const r = cardMenu.getBoundingClientRect();
  cardMenu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
  cardMenu.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
  cardMenu.querySelector('button').focus();
}

cardMenu.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-cmd]');
  if (!b || !menuMeme) return;
  const m = menuMeme;
  cardMenu.hidePopover();
  if (b.dataset.cmd === 'copy') copyMeme(m, fetchOriginal(m));
  else if (b.dataset.cmd === 'link') copyLink(m);
  else if (b.dataset.cmd === 'open') openViewer(m.id);
  else if (b.dataset.cmd === 'edit') openEditor(m.id);
  else if (b.dataset.cmd === 'download') {
    try {
      downloadBlob(await fetchOriginal(m), m.filename);
    } catch (err) {
      toast(`下載失敗：${err.message}`);
    }
  }
});
window.addEventListener('scroll', () => {
  try { cardMenu.hidePopover(); } catch { /* 沒開著 */ }
}, { passive: true });

// 取得原圖 Blob（檢視中的那張直接重用；其他的大多已在瀏覽器快取裡）
function fetchOriginal(m) {
  if (viewer.meme === m && viewer.blob) return Promise.resolve(viewer.blob);
  return fetch(origUrl(m)).then((res) => {
    if (res.status === 401) window.dispatchEvent(new Event('auth-expired'));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.blob();
  });
}

async function copyMeme(m, source) {
  if (!canCopyImage()) {
    toast('這個瀏覽器不支援複製圖片，請改用分享');
    return;
  }
  const isGif = m.mime === 'image/gif';
  toast('正在複製原圖…', 15000);
  try {
    await copyImage(source);
    toast(isGif
      ? '已複製。注意：剪貼簿只支援 PNG，GIF 貼上會是靜態圖；要動圖請用「分享」'
      : '已複製原圖到剪貼簿', isGif ? 5000 : 2000);
  } catch (e) {
    toast(e.name === 'NotAllowedError'
      ? '瀏覽器不允許寫入剪貼簿，請改用「分享」'
      : `複製失敗：${e.message}`);
  }
}

// 公開分享連結：不用登入就能看那一張原圖。貼到 Discord 時對方會自己抓圖，GIF 仍是動圖。
const linkCache = new Map();
function getShareLink(m) {
  let p = linkCache.get(m.id);
  if (!p) {
    p = api.link(m.id).then((r) => r.url);
    p.catch(() => linkCache.delete(m.id));
    linkCache.set(m.id, p);
  }
  return p;
}

async function copyLink(m) {
  const url = getShareLink(m);
  try {
    await copyText(url);
    toast(`已複製連結，貼到 Discord 會直接顯示${m.mime === 'image/gif' ? '動圖' : '圖片'}`, 3000);
  } catch (e) {
    // 取得連結失敗時，剪貼簿那邊的錯誤訊息不準，改顯示 API 的錯誤
    const apiErr = await url.then(() => null, (err) => err);
    if (apiErr) {
      toast(`取得連結失敗：${apiErr.message}`);
    } else if (e.name === 'NotAllowedError') {
      prompt('瀏覽器不允許寫入剪貼簿，請手動複製這個連結：', await url);
    } else {
      toast(`複製失敗：${e.message}`);
    }
  }
}

// ====================== 搜尋 ======================

searchInput.addEventListener('input', (e) => {
  // 注音輸入組字中（還是ㄅㄆㄇ符號）先不過濾，避免畫面一直閃空白
  if (e.isComposing && /[㄀-ㄯㆠ-ㆿˇˊˋ˙]/.test(searchInput.value)) return;
  applyFilter();
});
searchInput.addEventListener('compositionend', applyFilter);
$('#search-clear').addEventListener('click', () => {
  searchInput.value = '';
  applyFilter();
  searchInput.focus();
});

function applyFilter() {
  const q = searchInput.value;
  const terms = parseQuery(q);
  const emo = state.emotions;
  let shown = 0;
  for (const m of state.memes) {
    const ok = matches(m, terms) && (!emo.size || m.emotions.some((e) => emo.has(e)));
    state.cards.get(m.id).hidden = !ok;
    if (ok) shown++;
  }
  $('#search-clear').hidden = !q;
  updateTagBarActive(terms);

  const status = $('#status-line');
  status.replaceChildren();
  const empty = $('#empty');
  empty.hidden = true;

  if (!state.memes.length) {
    empty.textContent = '還沒有梗圖，按右上角 ＋ 上傳第一張吧';
    empty.hidden = false;
    return;
  }
  if (!terms.length && !emo.size) {
    status.append(`共 ${state.memes.length} 張 · ${formatBytes(state.usage.used)} / ${formatBytes(state.usage.limit)}`);
    return;
  }
  status.append(`找到 ${shown} 張`);
  const words = textWords(q);
  if (words.length && !state.fillQuery) {
    status.append(el('button', { class: 'link-btn', type: 'button', onclick: () => enterFillMode(words) },
      shown ? '沒有想要的那張？' : `把「${words.join(' ')}」加成某張圖的標籤`));
  }
  if (!shown) {
    empty.textContent = '找不到符合的梗圖';
    empty.hidden = false;
  }
}

// ---------- 情緒篩選（下拉選單，可複選，符合任一個就顯示） ----------

const emoBtn = $('#emo-btn');
const emoMenu = $('#emo-menu');
const emoFilter = emotionPicker({ onChange: (list) => setEmotionFilter(list) });
$('#emo-filter').append(emoFilter.root);

function setEmotionFilter(list) {
  state.emotions = new Set(list);
  emoFilter.set(list);
  const names = sortEmotions(state.emotions);
  emoBtn.textContent = names.length ? `${names.map(emojiOf).join('')} ▾` : '情緒 ▾';
  emoBtn.classList.toggle('active', names.length > 0);
  emoBtn.setAttribute('aria-label', names.length ? `情緒篩選：${names.join('、')}` : '依情緒篩選');
  $('#emo-clear').disabled = !names.length;
  applyFilter();
}

emoBtn.addEventListener('click', () => {
  if (emoMenu.matches(':popover-open')) {
    emoMenu.hidePopover();
    return;
  }
  emoMenu.showPopover();
  const b = emoBtn.getBoundingClientRect();
  const r = emoMenu.getBoundingClientRect();
  emoMenu.style.top = `${b.bottom + 6}px`;
  emoMenu.style.left = `${Math.max(8, Math.min(b.right - r.width, innerWidth - r.width - 8))}px`;
});
emoMenu.addEventListener('toggle', (e) => emoBtn.setAttribute('aria-expanded', String(e.newState === 'open')));
$('#emo-clear').addEventListener('click', () => setEmotionFilter([]));
$('#emo-clear').disabled = true;

// ---------- 自訂情緒（新增、修改、刪除；存在伺服器，各裝置共用） ----------

const emoDlg = $('#emo-dialog');
const emoEmoji = $('#emo-emoji');
const emoName = $('#emo-name');
let emoRequester = null; // 從編輯／上傳的「＋ 自訂」打開時，新增後自動幫那張圖選上
let emoEditing = null;   // 正在修改的自訂情緒

onAddRequest((picker) => openEmotionDialog(picker === emoFilter ? null : picker));
$('#custom-emo-btn').addEventListener('click', () => openEmotionDialog(null));

function openEmotionDialog(requester) {
  emoRequester = requester;
  if (emoMenu.matches(':popover-open')) emoMenu.hidePopover();
  resetEmotionForm();
  emoDlg.showModal();
  emoEmoji.focus();
}

function resetEmotionForm() {
  emoEditing = null;
  emoEmoji.value = '';
  emoName.value = '';
  $('#emo-submit').textContent = '新增';
  $('#emo-cancel-edit').hidden = true;
  $('#emo-error').textContent = '';
  updateEmotionPreview();
  renderCustomEmotionList();
}

function updateEmotionPreview() {
  $('#emo-preview').textContent = `${emoEmoji.value.trim() || '😇'} ${emoName.value.trim() || '平靜'}`;
}
emoEmoji.addEventListener('input', updateEmotionPreview);
emoName.addEventListener('input', updateEmotionPreview);

function emotionCounts() {
  const counts = new Map();
  for (const m of state.memes) for (const e of m.emotions) counts.set(e, (counts.get(e) || 0) + 1);
  return counts;
}

function renderCustomEmotionList() {
  const list = customEmotions();
  const counts = emotionCounts();
  $('#emo-custom-list').replaceChildren(...(list.length
    ? list.map((c) => el('div', { class: `emo-row${emoEditing?.id === c.id ? ' editing' : ''}`, dataset: { id: String(c.id) } },
      el('span', { class: 'emo-icon', 'aria-hidden': 'true' }, c.emoji),
      el('span', { class: 'emo-label' }, `${c.name} `, el('span', { class: 'count' }, `${counts.get(c.name) || 0} 張`)),
      el('button', { type: 'button', class: 'small', dataset: { act: 'edit' } }, '修改'),
      el('button', { type: 'button', class: 'small danger', dataset: { act: 'delete' } }, '刪除')))
    : [el('p', { class: 'empty-note' }, '還沒有自訂情緒。在上面輸入 emoji 和名稱後按「新增」。')]));
}

// 改名／刪除後，本機資料同步更新（伺服器那邊已經在同一個交易裡改好了）
function renameEmotionLocal(from, to) {
  for (const m of state.memes) {
    if (m.emotions.includes(from)) m.emotions = m.emotions.map((e) => (e === from ? to : e));
  }
}
function removeEmotionLocal(name) {
  for (const m of state.memes) {
    if (m.emotions.includes(name)) m.emotions = m.emotions.filter((e) => e !== name);
  }
}
function refreshAfterEmotionChange() {
  if (viewer.meme) renderViewerMeta(viewer.meme);
  applyFilter();
}

$('#emo-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const emoji = emoEmoji.value.trim();
  const name = emoName.value.trim();
  const btn = $('#emo-submit');
  btn.disabled = true;
  $('#emo-error').textContent = '';
  try {
    if (emoEditing) {
      const res = await api.updateEmotion(emoEditing.id, { emoji, name });
      if (res.renamed) renameEmotionLocal(res.renamed.from, res.renamed.to);
      setCustomEmotions(res.customEmotions, { renamed: res.renamed });
      toast(res.renamed && res.affected ? `已修改，${res.affected} 張圖一起更新` : '已修改');
      resetEmotionForm();
      refreshAfterEmotionChange();
    } else {
      const res = await api.addEmotion(emoji, name);
      setCustomEmotions(res.customEmotions);
      toast(`已新增「${res.emotion.emoji} ${res.emotion.name}」`);
      if (emoRequester) {
        emoRequester.select(res.emotion.name); // 從編輯／上傳打開的：直接幫那張圖選上
        emoDlg.close();
      } else {
        resetEmotionForm();
        emoEmoji.focus();
      }
    }
  } catch (err) {
    $('#emo-error').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

$('#emo-cancel-edit').addEventListener('click', resetEmotionForm);

$('#emo-custom-list').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const id = Number(b.closest('.emo-row').dataset.id);
  const c = customEmotions().find((x) => x.id === id);
  if (!c) return;
  if (b.dataset.act === 'edit') {
    emoEditing = c;
    emoEmoji.value = c.emoji;
    emoName.value = c.name;
    $('#emo-submit').textContent = '儲存修改';
    $('#emo-cancel-edit').hidden = false;
    $('#emo-error').textContent = '';
    updateEmotionPreview();
    renderCustomEmotionList();
    emoName.focus();
    return;
  }
  const n = emotionCounts().get(c.name) || 0;
  const msg = `刪除自訂情緒「${c.emoji} ${c.name}」嗎？` +
    (n ? `

已標記這個情緒的 ${n} 張圖會移除這個情緒（圖片本身不會被刪除）。` : '');
  if (!confirm(msg)) return;
  try {
    const res = await api.removeEmotion(c.id);
    removeEmotionLocal(c.name);
    setCustomEmotions(res.customEmotions);
    if (emoEditing?.id === c.id) resetEmotionForm();
    else renderCustomEmotionList();
    refreshAfterEmotionChange();
    toast(`已刪除「${c.emoji} ${c.name}」`);
  } catch (err) {
    toast(`刪除失敗：${err.message}`);
  }
});

// ---------- 補詞模式：搜不到時，顯示全部，挑一張把剛才的字詞加成標籤 ----------

function enterFillMode(words) {
  state.fillQuery = words.join(' ');
  searchInput.value = '';
  renderFillBanner();
  applyFilter();
  window.scrollTo({ top: 0 });
}

function exitFillMode(restoreSearch) {
  const q = state.fillQuery;
  state.fillQuery = null;
  renderFillBanner();
  if (restoreSearch && q) searchInput.value = q;
  applyFilter();
}

function renderFillBanner() {
  $('#fill-banner').hidden = !state.fillQuery;
  if (state.fillQuery) $('#fill-text').textContent = `補詞模式：找到那張後點右上角的筆，把「${state.fillQuery}」加成標籤`;
}
$('#fill-exit').addEventListener('click', () => exitFillMode(false));

// ---------- 標籤 ----------

function tagStats() {
  const map = new Map();
  for (const m of state.memes) {
    for (const t of m.tags) {
      const k = normalize(t);
      const e = map.get(k);
      if (e) e.count++;
      else map.set(k, { tag: t, key: k, count: 1 });
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-Hant'));
}

function renderTags() {
  const list = tagStats();
  const bar = $('#tag-bar');
  bar.hidden = !list.length;
  bar.replaceChildren(...list.map(({ tag, key, count }) =>
    el('button', { class: 'chip', type: 'button', dataset: { key, tag } }, tag, el('span', { class: 'count' }, String(count)))));
  $('#all-tags').replaceChildren(...list.map(({ tag }) => el('option', { value: tag })));
}

function updateTagBarActive(terms) {
  const active = new Set(terms.filter((t) => t.type === 'tag').map((t) => t.v));
  for (const b of $('#tag-bar').children) b.classList.toggle('active', active.has(b.dataset.key));
}

// 把「#標籤」加到搜尋條件後面（AND）；toggle 為 true 時再點一次會移除
function addTagFilter(tag, toggle) {
  const k = normalize(tag);
  const tokens = searchInput.value.split(/\s+/).filter(Boolean);
  const idx = tokens.findIndex((t) => t.length > 1 && t.startsWith('#') && normalize(t.slice(1)) === k);
  if (idx >= 0) {
    if (!toggle) return;
    tokens.splice(idx, 1);
  } else {
    tokens.push(`#${tag}`);
  }
  searchInput.value = tokens.join(' ');
  applyFilter();
}

$('#tag-bar').addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (b) addTagFilter(b.dataset.tag, true);
});

// ====================== 檢視原圖 ======================

const viewer = { meme: null, blob: null, url: null, ctrl: null };
const viewerImg = $('#viewer-img');
const viewerActions = ['#act-share', '#act-copy', '#act-download'].map((s) => $(s));

function openViewer(id) {
  const m = state.byId.get(id);
  if (!m) return;
  resetViewer();
  viewer.meme = m;

  // 先用縮圖墊底，原圖下載完再換上
  viewerImg.classList.add('preview');
  if (m.thumbV) viewerImg.src = thumbUrl(m);
  else viewerImg.removeAttribute('src');
  $('#viewer-loading').textContent = `載入原圖中…（${formatBytes(m.size)}）`;
  $('#viewer-loading').hidden = false;
  $('#act-rethumb').hidden = true;
  viewerActions.forEach((b) => (b.disabled = true));
  renderViewerMeta(m);
  viewerDlg.showModal();
  loadOriginal(m);
}

async function loadOriginal(m) {
  const ctrl = new AbortController();
  viewer.ctrl = ctrl;
  try {
    const res = await fetch(origUrl(m), { signal: ctrl.signal });
    if (res.status === 401) {
      window.dispatchEvent(new Event('auth-expired'));
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (viewer.meme !== m) return;
    viewer.blob = blob;
    viewer.url = URL.createObjectURL(blob);
    viewerImg.src = viewer.url; // object URL 的 <img> 一樣會播放 GIF
    viewerImg.classList.remove('preview');
    $('#viewer-loading').hidden = true;
    viewerActions.forEach((b) => (b.disabled = false));
    $('#act-rethumb').hidden = !!m.thumbV;
  } catch (e) {
    if (e.name !== 'AbortError') $('#viewer-loading').textContent = `原圖載入失敗：${e.message}`;
  }
}

function renderViewerMeta(m) {
  const date = new Date(m.createdAt).toLocaleDateString('zh-TW');
  const dim = m.width && m.height ? ` · ${m.width}×${m.height}` : '';
  $('#viewer-info').textContent = `${m.filename} · ${formatBytes(m.size)}${dim} · ${date}`;
  const desc = $('#viewer-desc');
  desc.textContent = m.description;
  desc.hidden = !m.description; // 描述欄位已不使用，只有舊資料才顯示
  $('#viewer-tags').replaceChildren(
    ...sortEmotions(m.emotions).map((e) => el('button', { class: 'chip emo', type: 'button', dataset: { emo: e } }, `${emojiOf(e)} ${e}`)),
    ...m.tags.map((t) => el('button', { class: 'chip', type: 'button', dataset: { tag: t } }, `#${t}`)));
}

function resetViewer() {
  viewer.ctrl?.abort();
  if (viewer.url) URL.revokeObjectURL(viewer.url);
  Object.assign(viewer, { meme: null, blob: null, url: null, ctrl: null });
}

viewerDlg.addEventListener('close', () => {
  resetViewer();
  viewerImg.removeAttribute('src');
});

// 點標籤：關閉檢視，以該標籤篩選
$('#viewer-tags').addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  viewerDlg.close();
  if (b.dataset.emo) setEmotionFilter([...state.emotions, b.dataset.emo]); // 點情緒：加進情緒篩選
  else addTagFilter(b.dataset.tag, false);
});

$('#act-share').addEventListener('click', async () => {
  const { meme, blob } = viewer;
  if (!blob) return;
  const result = await shareOrDownload(blob, meme.filename, meme.mime);
  if (result === 'downloaded') toast('這個瀏覽器無法分享檔案，已改為下載');
});

$('#act-copy').addEventListener('click', () => {
  if (viewer.blob) copyMeme(viewer.meme, viewer.blob);
});

$('#act-link').addEventListener('click', () => {
  if (viewer.meme) copyLink(viewer.meme);
});

$('#act-download').addEventListener('click', () => {
  if (viewer.blob) downloadBlob(viewer.blob, viewer.meme.filename);
});

$('#act-edit').addEventListener('click', () => {
  if (viewer.meme) openEditor(viewer.meme.id);
});

$('#act-delete').addEventListener('click', async () => {
  const m = viewer.meme;
  if (!m) return;
  const name = m.description ? `「${m.description.slice(0, 30)}」` : m.filename;
  if (!confirm(`確定要刪除 ${name} 嗎？\n\n原圖、縮圖與標籤都會一起刪除，無法復原。`)) return;
  try {
    const { usage } = await api.remove(m.id);
    state.usage = usage;
    viewerDlg.close();
    removeMemeLocal(m);
    toast('已刪除');
  } catch (e) {
    toast(`刪除失敗：${e.message}`);
  }
});

$('#act-rethumb').addEventListener('click', async () => {
  const { meme, blob } = viewer;
  if (!blob) return;
  try {
    const t = await makeThumbnail(blob);
    const r = await api.uploadThumb(meme.id, t.blob);
    Object.assign(meme, { thumbV: r.thumbV, thumbSize: r.thumbSize });
    state.usage = r.usage;
    refreshCard(meme);
    $('#act-rethumb').hidden = true;
    toast('縮圖已重建');
  } catch (e) {
    toast(`重建縮圖失敗：${e.message}`);
  }
});

// ====================== 編輯 ======================

const editorTags = new TagInput($('#editor-tags'), 'all-tags');
const editorEmo = emotionPicker();
$('#editor-emotions').append(editorEmo.root);
let editing = null;
let editorWords = [];

function openEditor(id) {
  const m = state.byId.get(id);
  if (!m) return;
  editing = m;
  const thumb = $('#editor-thumb');
  thumb.hidden = !m.thumbV;
  if (m.thumbV) thumb.src = thumbUrl(m);
  // 描述欄位已不使用：只有舊資料本來就有描述才顯示
  $('#editor-desc-wrap').hidden = !m.description;
  $('#editor-desc').value = m.description;
  editorTags.setTags(m.tags);
  editorEmo.set(m.emotions);

  // 補詞模式的字詞優先，否則用目前搜尋框裡的字詞
  editorWords = state.fillQuery ? state.fillQuery.split(/\s+/) : textWords(searchInput.value);
  const btn = $('#editor-add-query');
  btn.hidden = !editorWords.length;
  btn.textContent = `＋ 把「${editorWords.join(' ')}」加成標籤`;
  editorDlg.showModal();
}

$('#editor-add-query').addEventListener('click', () => {
  const before = editorTags.getTags().length;
  editorWords.forEach((w) => editorTags.add(w));
  if (editorTags.tags.length === before) toast('標籤裡已經有這些字詞了');
});

$('#editor-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const m = editing;
  if (!m) return;
  const save = $('#editor-save');
  save.disabled = true;
  try {
    const patch = { tags: editorTags.getTags(), emotions: editorEmo.get() };
    if (!$('#editor-desc-wrap').hidden) patch.description = $('#editor-desc').value;
    const { meme } = await api.update(m.id, patch);
    Object.assign(m, meme);
    buildIndex(m);
    if (viewer.meme === m) renderViewerMeta(m);
    editorDlg.close();
    renderTags();
    if (state.fillQuery) exitFillMode(true); // 補完後自動用剛才的字詞再搜一次，確認找得到
    else applyFilter();
    toast('已儲存');
  } catch (err) {
    toast(`儲存失敗：${err.message}`);
  } finally {
    save.disabled = false;
  }
});

// ====================== 上傳 ======================

const upload = { items: [], running: false };

$('#upload-btn').addEventListener('click', () => {
  renderUploadSummary();
  uploaderDlg.showModal();
});

$('#file-input').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  await addFilesToUploader(files);
});

// 新加入的圖片放在清單最上面（由上到下 = 由新到舊）；同一批依檔案時間由新到舊。
// focus：貼上圖片後，游標直接跳到最新那張的標籤框，可以馬上打字。
async function addFilesToUploader(files, { focus = false } = {}) {
  if (!uploaderDlg.open) {
    renderUploadSummary();
    uploaderDlg.showModal();
  }
  const newestFirst = [...files].sort((a, b) => b.lastModified - a.lastModified);
  for (let i = newestFirst.length - 1; i >= 0; i--) await addUploadItem(newestFirst[i]);
  renderUploadSummary();
  if (focus) {
    const top = upload.items.find((i) => i.status === 'pending');
    if (top) {
      uploaderDlg.scrollTop = 0;
      top.tags.input.focus();
    }
  }
}

// ---------- 從剪貼簿上傳（剪貼簿只放得下靜態圖，通常是 PNG） ----------

function clipboardFile(blob, type) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const mime = blob.type || type;
  return new File([blob], `clipboard-${stamp}.${EXT[mime] || 'png'}`, { type: mime });
}

const PASTE_FALLBACK = '請在「長按 →貼上」框框裡長按，選「貼上」';

$('#paste-btn').addEventListener('click', async () => {
  if (!navigator.clipboard?.read) {
    toast(`這個瀏覽器不支援直接讀取剪貼簿，${PASTE_FALLBACK}`);
    return;
  }
  try {
    const files = [];
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (type) files.push(clipboardFile(await item.getType(type), type));
    }
    if (!files.length) {
      toast('剪貼簿裡沒有圖片');
      return;
    }
    await addFilesToUploader(files, { focus: true });
  } catch (e) {
    toast(e.name === 'NotAllowedError' ? `瀏覽器不允許讀取剪貼簿，${PASTE_FALLBACK}` : `讀取剪貼簿失敗：${e.message}`);
  }
});

// 貼上事件：手機在框框長按 →「貼上」，或電腦上在任何地方按 Ctrl+V
document.addEventListener('paste', async (e) => {
  if ($('#app-view').hidden) return;
  // 在描述、搜尋等文字框貼上「含文字」的內容時，照常貼文字
  if (e.target.closest?.('input, textarea') && e.clipboardData?.types.includes('text/plain')) return;
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
  if (!files.length) {
    // 不是圖片：在框框裡就擋掉（避免貼進文字），其他輸入框照常貼上
    if (e.target.closest?.('#paste-zone')) {
      e.preventDefault();
      toast('剪貼簿裡沒有圖片');
    }
    return;
  }
  e.preventDefault();
  await addFilesToUploader(files.map((f) => clipboardFile(f, f.type)), { focus: true });
});

// 框框只用來接收貼上，不讓任何文字被打進去
$('#paste-zone').addEventListener('beforeinput', (e) => {
  if (e.inputType !== 'insertFromPaste') e.preventDefault();
});

async function addUploadItem(file) {
  const mime = await sniffImageType(file);
  const item = { file, mime, status: 'pending', thumb: null, thumbPromise: null };

  item.preview = el('img', { class: 'preview', alt: '' });
  item.sizeEl = el('div', { class: 'size' },
    formatBytes(file.size), el('span', { class: 'sub' }, mime ? ` · ${EXT[mime].toUpperCase()}` : ''));
  item.stateEl = el('div', { class: 'state' });
  item.bar = el('div');
  item.progress = el('div', { class: 'progress', hidden: true }, item.bar);
  const tagBox = el('div');
  item.tags = new TagInput(tagBox, 'all-tags');
  item.emo = emotionPicker(); // 不選就是沒有情緒標籤
  item.removeBtn = el('button', { type: 'button', class: 'icon-btn ghost', 'aria-label': '移除' }, '✕');
  item.removeBtn.addEventListener('click', () => {
    if (item.status === 'uploading') return;
    upload.items = upload.items.filter((x) => x !== item);
    item.node.remove();
    if (item.preview.src) URL.revokeObjectURL(item.preview.src);
    renderUploadSummary();
  });
  item.node = el('div', { class: 'upload-item' },
    item.preview,
    el('div', {}, el('div', { class: 'name' }, file.name), item.sizeEl, item.stateEl, item.progress),
    item.removeBtn,
    el('div', { class: 'fields' }, tagBox, item.emo.root));

  upload.items.unshift(item);
  $('#upload-list').prepend(item.node);

  if (!mime) {
    setItemState(item, 'error', '不支援的格式（只接受 JPG、PNG、GIF、WebP）');
  } else if (file.size > MAX_REQUEST_BYTES) {
    setItemState(item, 'error', '超過 100 MB：Cloudflare 免費方案單次上傳的上限，無法上傳');
  } else {
    item.thumbPromise = makeThumbnail(file).then((t) => {
      item.thumb = t;
      item.preview.src = URL.createObjectURL(t.blob);
      item.sizeEl.lastChild.textContent += ` · ${t.width}×${t.height} · 縮圖 ${formatBytes(t.blob.size)}`;
      renderUploadSummary();
      return t;
    });
    item.thumbPromise.catch((err) => setItemState(item, 'error', `無法讀取這張圖片：${err.message}`));
  }
}

function setItemState(item, status, text) {
  item.status = status;
  item.stateEl.textContent = text || '';
  item.stateEl.className = `state${status === 'done' ? ' ok' : status === 'error' || status === 'failed' ? ' err' : ''}`;
  const locked = status === 'uploading' || status === 'done' || status === 'partial';
  item.tags.setDisabled(locked);
  item.emo.setDisabled(locked);
  item.removeBtn.disabled = status === 'uploading';
}

function renderUploadSummary() {
  const pending = upload.items.filter((i) => i.status === 'pending' || i.status === 'failed');
  const bytes = pending.reduce((s, i) => s + i.file.size + (i.thumb?.blob.size || 0), 0);
  const { used, limit } = state.usage;
  const after = used + bytes;
  const summary = $('#upload-summary');
  summary.classList.toggle('err', after > limit);
  summary.textContent = pending.length
    ? `待上傳 ${pending.length} 張，共 ${formatBytes(bytes)}；上傳後用量 ${formatBytes(after)} / ${formatBytes(limit)}${after > limit ? '（會超過上限）' : ''}`
    : `目前用量 ${formatBytes(used)} / ${formatBytes(limit)}`;
  $('#upload-start').disabled = upload.running || !pending.length;
}

$('#upload-start').addEventListener('click', async () => {
  upload.running = true;
  renderUploadSummary();
  // 從清單最下面（最舊）開始傳，最上面（最新）最後傳，網格最上面就會是最新貼上的那張
  for (const item of [...upload.items].reverse()) {
    if (item.status !== 'pending' && item.status !== 'failed') continue;
    if ((await uploadOne(item)) === 'stop') break;
  }
  upload.running = false;
  renderUploadSummary();
  const failed = upload.items.filter((i) => i.status === 'failed').length;
  if (!failed && upload.items.every((i) => i.status === 'done')) toast('全部上傳完成');
});

async function uploadOne(item) {
  setItemState(item, 'uploading', '準備縮圖…');
  let thumb;
  try {
    thumb = await item.thumbPromise;
  } catch {
    return; // 已標記為 error
  }
  const meta = {
    filename: ensureExt(item.file.name, item.mime),
    tags: item.tags.getTags(),
    emotions: item.emo.get(),
    width: thumb.width,
    height: thumb.height,
    thumbSize: thumb.blob.size,
  };

  item.progress.hidden = false;
  item.bar.style.width = '0';
  let res;
  try {
    res = await api.uploadOriginal(item.file, item.mime, meta, (p) => {
      item.bar.style.width = `${Math.round(p * 100)}%`;
      item.stateEl.textContent = `上傳原圖 ${Math.round(p * 100)}%`;
    });
  } catch (err) {
    item.progress.hidden = true;
    if (err.data?.usage) state.usage = err.data.usage;
    setItemState(item, 'failed', err.status === 413 ? err.message : `上傳失敗：${err.message}（可再按一次「全部上傳」重試）`);
    renderUploadSummary();
    return err.status === 401 || err.status === 413 ? 'stop' : undefined;
  }

  const meme = res.meme;
  state.usage = res.usage;
  addMemeLocal(meme);

  item.stateEl.textContent = '上傳縮圖…';
  try {
    const t = await api.uploadThumb(meme.id, thumb.blob);
    Object.assign(meme, { thumbV: t.thumbV, thumbSize: t.thumbSize });
    state.usage = t.usage;
    refreshCard(meme);
    setItemState(item, 'done', '完成 ✓');
  } catch (err) {
    setItemState(item, 'partial', `原圖已上傳，但縮圖失敗（${err.message}）。可點開那張圖按「重建縮圖」`);
  }
  item.progress.hidden = true;
  applyFilter();
  renderUploadSummary();
}

// 關閉上傳視窗時，清掉已完成的項目
uploaderDlg.addEventListener('close', () => {
  if (upload.running) return;
  upload.items = upload.items.filter((i) => {
    if (i.status === 'done' || i.status === 'partial') {
      i.node.remove();
      if (i.preview.src) URL.revokeObjectURL(i.preview.src);
      return false;
    }
    return true;
  });
});

// ====================== 選單 ======================

function renderUsage() {
  const { used, limit } = state.usage;
  $('#usage-bar').style.width = `${Math.min(100, (used / limit) * 100)}%`;
  $('#usage-text').textContent = `${formatBytes(used)} / ${formatBytes(limit)}（${state.memes.length} 張）`;
}

$('#menu-btn').addEventListener('click', () => {
  renderUsage();
  menuDlg.showModal();
});

$('#recalc-btn').addEventListener('click', async () => {
  try {
    const { usage } = await api.recalc();
    state.usage = usage;
    renderUsage();
    applyFilter();
    toast('已重新計算容量');
  } catch (e) {
    toast(`校正失敗：${e.message}`);
  }
});

$('#logout-btn').addEventListener('click', async () => {
  if (!confirm('確定要登出嗎？')) return;
  try { await api.logout(); } catch { /* 無論如何都清掉本機資料 */ }
  if ('caches' in window) {
    await Promise.all([caches.delete('thumbs'), caches.delete('api')]);
  }
  location.reload();
});

// ====================== 對話框共用 ======================

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-close]');
  if (b) b.closest('dialog')?.close();
});
