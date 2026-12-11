-- 自訂情緒：使用者在內建 12 種之外新增的情緒（emoji + 名稱）。
-- 每張圖的 memes.emotions 存的是名稱，所以改名或刪除時，程式會一併更新所有用到它的圖。
CREATE TABLE IF NOT EXISTS custom_emotions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL UNIQUE,   -- 例如「平靜」（不可和內建或其他自訂情緒重複）
  emoji      TEXT    NOT NULL,          -- 例如「😇」
  created_at INTEGER NOT NULL           -- Unix 毫秒；選單依建立順序排列
);
