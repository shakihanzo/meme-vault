// HTTP 回應小工具

export function json(data, init = {}) {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function error(status, message, extra = {}, headers = {}) {
  return json({ error: message, ...extra }, { status, headers });
}

// 會修改資料的請求必須來自同一個網域（防 CSRF）。
// 瀏覽器對非 GET/HEAD 的 fetch/XHR 一律會帶 Origin 標頭。
export function isSameOrigin(request) {
  const origin = request.headers.get('Origin');
  return origin !== null && origin === new URL(request.url).origin;
}
