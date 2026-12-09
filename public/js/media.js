// 分享、複製、下載
import { toPng } from './image.js';

// 回傳 'shared' | 'cancelled' | 'downloaded'
// blob 必須事先下載好：navigator.share 只能在使用者點擊後短時間內呼叫，
// 若點了才開始下載大檔，可能超過時限而失敗。
export async function shareOrDownload(blob, filename, mime) {
  const file = new File([blob], filename, { type: mime }); // 原始位元組，GIF 維持動圖
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled'; // 使用者關掉分享選單
      console.warn('分享失敗，改為下載', e);
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function canCopyImage() {
  return !!(navigator.clipboard?.write && typeof ClipboardItem !== 'undefined');
}

// 非同步剪貼簿 API 的圖片格式只支援 image/png。
// source 可以是 Blob 或「之後才會拿到 Blob 的 Promise」（例如正在下載原圖）：
// 必須在使用者操作的當下呼叫 clipboard.write，下載與轉檔放進 Promise 裡進行。
// 複製文字（例如分享連結）。source 可以是字串或之後才拿到字串的 Promise：
// 用 ClipboardItem 包 Promise，才能在點擊當下呼叫、等 API 回來再寫入。
export async function copyText(source) {
  if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
    try {
      const blob = Promise.resolve(source).then((t) => new Blob([t], { type: 'text/plain' }));
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      return;
    } catch (e) {
      if (e.name !== 'NotAllowedError') throw e;
    }
  }
  if (!navigator.clipboard?.writeText) throw Object.assign(new Error('不支援剪貼簿'), { name: 'NotAllowedError' });
  await navigator.clipboard.writeText(await source);
}

export async function copyImage(source) {
  if (!canCopyImage()) throw new Error('這個瀏覽器不支援複製圖片');
  const png = Promise.resolve(source).then((b) => (b.type === 'image/png' ? b : toPng(b)));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}
