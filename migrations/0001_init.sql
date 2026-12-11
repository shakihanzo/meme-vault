-- 私人梗圖資料庫 D1 schema：初始資料表
-- 由 wrangler 的 D1 migrations 管理（已套用過的不會再執行），套用方式：
--   本機：npm run db:init:local
--   線上：npm run db:init:remote（setup 安裝程式會自動執行）
-- 全部使用 IF NOT EXISTS / INSERT OR IGNORE：舊版用 schema.sql 建好的資料庫，套用時也不會出錯或動到資料。

-- 每張梗圖一列。
-- tags 以 JSON 陣列字串儲存（例如 '["貓","傻眼"]'）：
--   搜尋全部在前端進行，後端從不需要「依標籤查詢」，
--   所以不拆成關聯表；編輯時只寫一列、讀取時不必 JOIN。
-- R2 物件 key 由 id 推得：orig/<id>、thumb/<id>，因此不另存 key。
CREATE TABLE IF NOT EXISTS memes (
  id          TEXT    PRIMARY KEY,               -- crypto.randomUUID()
  description TEXT    NOT NULL DEFAULT '',
  tags        TEXT    NOT NULL DEFAULT '[]',     -- JSON 陣列
  filename    TEXT    NOT NULL,                  -- 原始檔名（分享／下載時使用）
  mime        TEXT    NOT NULL,                  -- image/jpeg、image/png、image/gif、image/webp
  orig_size   INTEGER NOT NULL,                  -- 原圖位元組數
  thumb_size  INTEGER NOT NULL DEFAULT 0,        -- 縮圖位元組數（上傳前先以預估值預留）
  thumb_v     INTEGER NOT NULL DEFAULT 0,        -- 縮圖版本（上傳時間戳）；0 表示尚無縮圖
  width       INTEGER,
  height      INTEGER,
  created_at  INTEGER NOT NULL,                  -- Unix 毫秒
  updated_at  INTEGER NOT NULL
);

-- 列表依上傳時間由新到舊排序
CREATE INDEX IF NOT EXISTS idx_memes_created_at ON memes (created_at DESC);

-- 總使用容量（原圖 + 縮圖），固定只有 id = 1 這一列。
-- 上傳時用「條件式 UPDATE」原子地預留空間，避免同時上傳造成超額。
CREATE TABLE IF NOT EXISTS stats (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  total_bytes INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO stats (id, total_bytes) VALUES (1, 0);

-- 登入失敗紀錄（防暴力破解）：每個 IP 15 分鐘內最多失敗 5 次。
CREATE TABLE IF NOT EXISTS login_attempts (
  ip           TEXT    PRIMARY KEY,
  fail_count   INTEGER NOT NULL,
  window_start INTEGER NOT NULL                  -- Unix 毫秒
);
