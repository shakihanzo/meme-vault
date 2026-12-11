// 與後端 API 溝通
import { jsonToB64url } from './util.js';

export class ApiError extends Error {
  constructor(status, message, data = null) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

// 任何請求收到 401（登入失效）時通知 app 顯示登入畫面
function notifyUnauthorized(path) {
  if (path !== '/api/login') window.dispatchEvent(new Event('auth-expired'));
}

async function request(path, opts = {}) {
  let res;
  try {
    res = await fetch(path, { credentials: 'same-origin', ...opts });
  } catch {
    throw new ApiError(0, '網路連線失敗');
  }
  let data = null;
  if ((res.headers.get('Content-Type') || '').includes('application/json')) {
    data = await res.json().catch(() => null);
  }
  if (!res.ok) {
    if (res.status === 401) notifyUnauthorized(path);
    throw new ApiError(res.status, data?.error || `HTTP ${res.status}`, data);
  }
  return data;
}

const jsonBody = (method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const thumbUrl = (m) => `/img/thumb/${m.id}?v=${m.thumbV}`;
export const origUrl = (m) => `/img/orig/${m.id}`;

export const api = {
  list: () => request('/api/memes'),
  login: (password) => request('/api/login', jsonBody('POST', { password })),
  logout: () => request('/api/logout', { method: 'POST' }),
  update: (id, patch) => request(`/api/memes/${id}`, jsonBody('PATCH', patch)),
  remove: (id) => request(`/api/memes/${id}`, { method: 'DELETE' }),
  link: (id) => request(`/api/memes/${id}/link`),
  recalc: () => request('/api/stats/recalc', { method: 'POST' }),
  addEmotion: (emoji, name) => request('/api/emotions', jsonBody('POST', { emoji, name })),
  updateEmotion: (id, patch) => request(`/api/emotions/${id}`, jsonBody('PATCH', patch)),
  removeEmotion: (id) => request(`/api/emotions/${id}`, { method: 'DELETE' }),
  uploadThumb: (id, blob) =>
    request(`/api/memes/${id}/thumb`, { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob }),

  // 原圖用 XHR 上傳，才拿得到上傳進度
  uploadOriginal(file, mime, meta, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/memes');
      xhr.setRequestHeader('Content-Type', mime);
      xhr.setRequestHeader('X-Meme-Meta', jsonToB64url(meta));
      xhr.responseType = 'json';
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress?.(e.loaded / e.total);
      };
      xhr.onload = () => {
        const data = xhr.response;
        if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
        if (xhr.status === 401) notifyUnauthorized('/api/memes');
        reject(new ApiError(xhr.status, data?.error || `HTTP ${xhr.status}`, data));
      };
      xhr.onerror = () => reject(new ApiError(0, '網路連線失敗'));
      xhr.send(file);
    });
  },
};
