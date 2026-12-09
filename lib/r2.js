// 從 R2 讀出圖片並回傳（/img/* 已通過登入驗證；/s/* 已通過分享簽章驗證）

// 每個 id 對應的圖片內容永遠不變（縮圖重建時網址會帶新的 ?v=），
// 所以可以讓手機快取一年；private 表示只能存在使用者自己的瀏覽器，不能被 CDN 共用快取。
const IMAGE_CACHE_CONTROL = 'private, max-age=31536000, immutable';

// head: true 時只回標頭（HEAD 請求，例如連結預覽機器人先探測檔案大小與格式）
export async function serveObject(request, env, key, { cacheControl = IMAGE_CACHE_CONTROL, head = false } = {}) {
  // onlyIf 會處理 If-None-Match / If-Modified-Since，條件不成立時回傳沒有 body 的物件
  const object = head ? await env.BUCKET.head(key) : await env.BUCKET.get(key, { onlyIf: request.headers });
  if (object === null) {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('ETag', object.httpEtag);
  headers.set('Cache-Control', cacheControl);
  headers.set('X-Content-Type-Options', 'nosniff');
  if (head) {
    headers.set('Content-Length', String(object.size));
    return new Response(null, { headers });
  }
  if (!('body' in object) || !object.body) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(object.body, { headers });
}
