-- 情緒標籤：每張圖可以有 0 個或多個情緒（例如 '["好笑","傻眼"]'），以 JSON 陣列儲存。
-- 和一般標籤分開存：情緒只能從固定的 12 種裡選，篩選時用「符合任一個（OR）」的邏輯。
ALTER TABLE memes ADD COLUMN emotions TEXT NOT NULL DEFAULT '[]';
