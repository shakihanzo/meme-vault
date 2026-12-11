// 前端本機搜尋
// - 以空白（含全形空白）分隔多個關鍵字，全部都要命中（AND）
// - 一般關鍵字：在「描述 + 所有標籤」中做子字串比對，不分大小寫
// - #關鍵字：必須完全等於某個標籤（點標籤篩選時使用）
// - NFKC 正規化：全形英數 → 半形，讓「ＯＫ」也能找到「ok」

export const normalize = (s) => (s || '').normalize('NFKC').toLowerCase();

const SEP = '\u0001'; // 欄位分隔字元，避免關鍵字跨越描述與標籤的邊界誤中

export function buildIndex(m) {
  if (!Array.isArray(m.emotions)) m.emotions = []; // 舊資料或資料庫還沒更新時，當作沒有情緒

  m._hay = [m.description, ...m.tags].map(normalize).join(SEP);
  m._tags = new Set(m.tags.map(normalize));
}

const isTagToken = (t) => t.length > 1 && t.startsWith('#');

export function parseQuery(q) {
  return normalize(q)
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => (isTagToken(t) ? { type: 'tag', v: t.slice(1) } : { type: 'text', v: t }));
}

export function matches(m, terms) {
  for (const t of terms) {
    if (t.type === 'tag' ? !m._tags.has(t.v) : !m._hay.includes(t.v)) return false;
  }
  return true;
}

// 搜尋框中「非 #標籤」的原始字詞（補詞模式加成標籤時使用，保留原本寫法）
export function textWords(q) {
  return (q || '').split(/\s+/).filter((w) => w && !isTagToken(w));
}
