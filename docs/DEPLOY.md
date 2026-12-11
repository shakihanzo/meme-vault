# 從零開始部署（Windows）

## 最簡單的方式：一鍵安裝

1. 註冊 Cloudflare 帳號（見下方第 1 節）。
2. 雙擊專案資料夾裡的 `setup.bat`（Mac／Linux：裝好 Node.js 22 以上後執行 `npm run setup`）。

安裝程式（`scripts/setup.mjs`）會自動做完下方第 0、3～8 節的所有步驟：
- 沒有 Node.js 時用 winget 自動安裝
- 安裝 wrangler
- 打開瀏覽器讓你登入授權
- 建立 R2 bucket、D1 資料庫並把 ID 寫進 `wrangler.toml`
- 建立資料表和 Pages 專案
- 產生 `SESSION_SECRET`，詢問並設定登入密碼
- 部署，最後顯示網址

如果帳號還沒開通 R2（第 2 節），它會打開 R2 頁面等你開通。

每一步都可以重複執行：已經存在的東西會沿用，不會刪資料。所以更新程式也是再執行一次 `setup.bat`。改密碼則用 `change-password.bat`（或 `npm run change-password`）。

> 測試安裝流程但不想真的建立任何東西：先設定環境變數 `SETUP_DRY_RUN=1` 再執行。查詢類的指令照常執行，會建立或修改東西的指令只印出、不執行。

以下是手動步驟，安裝程式失敗、或想了解每一步在做什麼時參考。

---

照順序做即可。所有指令都在 **PowerShell** 裡、**專案資料夾**（有 `wrangler.toml` 的那層）執行。
標「需要查證」的地方，代表 Cloudflare 介面文字可能和這裡寫的不同，請以實際畫面為準。

---

## 0. 準備

1. 安裝 Node.js LTS（22 版以上）：https://nodejs.org 。
2. 把專案放到**路徑短一點**的資料夾，例如 `C:\dev\meme-vault`（Windows 路徑太長會讓本機資料庫開不起來）。
3. 在專案資料夾安裝套件：

   ```powershell
   npm install
   ```

> 如果出現「因為這個系統上已停用指令碼執行，所以無法載入 npx.ps1」，執行一次下面這行後重開 PowerShell：
>
> ```powershell
> Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
> ```

## 1. 註冊 Cloudflare 帳號

1. 打開 https://dash.cloudflare.com/sign-up ，用 Email 和密碼註冊。
2. 到信箱點驗證信。
3. 登入後如果問你要不要新增網站（Add a domain），可以略過。這個專案用免費的 `*.pages.dev`，**不需要網域**。

## 2. 啟用 R2（需要綁付款方式）

1. Cloudflare 儀表板左側選單 →「R2 物件儲存」（R2 Object Storage）。
2. 點「購買 R2 方案／啟用 R2」，選**免費方案**（介面文字**需要查證**）。
3. 依指示新增付款方式（信用卡或 PayPal）。只要不超過免費額度就不會扣款：
   - 每月 10 GB-月的儲存空間（本專案限制在 9 GB）
   - 每月 100 萬次寫入、1,000 萬次讀取
4. 建議：到「通知」（Notifications）看有沒有用量或帳單通知可以開（**需要查證**是否有適用的通知類型），超過時會收到 Email。

> 這個 bucket **不要**開啟公開存取，也**不要**啟用 r2.dev 子網域。圖片只會透過程式驗證登入後讀取。

## 3. 讓 wrangler 登入你的帳號

```powershell
npx wrangler login
```

瀏覽器會打開 Cloudflare 授權頁面，按「Allow」。回到 PowerShell 看到登入成功即可。確認方式：

```powershell
npx wrangler whoami
```

## 4. 建立 R2 bucket

```powershell
npx wrangler r2 bucket create meme-vault
```

## 5. 建立 D1 資料庫並建立資料表

1. 建立資料庫：

   ```powershell
   npx wrangler d1 create meme-vault
   ```

2. 輸出裡會有一段 `database_id = "xxxxxxxx-xxxx-..."`。把它貼到 `wrangler.toml`，取代原本的 `00000000-0000-0000-0000-000000000000`。
   - 新版 wrangler 可能會問你要不要自動加進設定檔（**需要查證**）。如果它自動新增了一段 `[[d1_databases]]`，請確認整個檔案**只有一段** D1 設定，而且 `binding = "DB"`。
3. 把資料表建到線上資料庫（套用 `migrations/` 裡還沒套用過的檔案；之後更新程式時也要再執行一次）：

   ```powershell
   npm run db:init:remote
   ```

4. 確認有建成功（應該看到一列 `total_bytes = 0`）：

   ```powershell
   npx wrangler d1 execute meme-vault --remote --command "SELECT * FROM stats"
   ```

## 6. 建立 Pages 專案

```powershell
npx wrangler pages project create meme-vault --production-branch main
```

- 網址會是 `https://meme-vault.pages.dev`。如果這個名稱已被別人用掉，Cloudflare 會在網址後面加隨機字串，輸出會告訴你實際網址。
- 如果想換一個專案名稱（例如 `my-memes`），要同時修改 `wrangler.toml` 的 `name`，以及下面所有指令裡的 `meme-vault`（只限 `--project-name` 那些；R2 和 D1 的名稱不用改）。

## 7. 設定密碼與簽章金鑰（secret）

1. 產生一組隨機的 `SESSION_SECRET`，複製輸出的那一串：

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

2. 設定 `SESSION_SECRET`，出現提示時貼上剛才那串，按 Enter：

   ```powershell
   npx wrangler pages secret put SESSION_SECRET --project-name meme-vault
   ```

3. 設定登入密碼 `APP_PASSWORD`。建議 12 個字元以上，不要和其他網站共用：

   ```powershell
   npx wrangler pages secret put APP_PASSWORD --project-name meme-vault
   ```

> 之後想讓所有裝置都登出，換一個新的 `SESSION_SECRET` 再重新部署即可。這也會讓所有「複製連結」產生的分享網址失效。
>
> （可選）若想**只**讓分享網址失效、不登出：用第 1 步的指令再產生一串，設定成 `SHARE_SECRET`，再重新部署：
>
> ```powershell
> npx wrangler pages secret put SHARE_SECRET --project-name meme-vault
> ```

## 8. 部署

```powershell
npm run deploy
```

（等同於 `npx wrangler pages deploy --branch main`。）完成後會顯示網址。用電腦瀏覽器打開 `https://meme-vault.pages.dev`，應該看到「圖庫」的登入畫面。輸入密碼後顯示「還沒有梗圖」，就代表部署成功。

> secret 是在部署時套用的。如果你是先部署、後設定 secret，請再執行一次 `npm run deploy`。

## 9. 在 Android Chrome 加到主畫面

1. 手機用 Chrome 打開 `https://meme-vault.pages.dev`，登入一次。
2. 點右上角 ⋮ →「加到主畫面」或「安裝應用程式」→「安裝」（選單文字依 Chrome 版本不同）。
3. 主畫面會出現「圖庫」圖示。打開後是全螢幕 App，不會顯示網址列。
4. 安裝後的 App 和 Chrome 共用登入狀態。一年內不需要再輸入密碼，期間只要有使用就會自動續期。

## 之後更新程式

1. 修改程式。
2. 把 `public/sw.js` 的 `SHELL_VERSION` 加 1（例如 `'v1'` 改成 `'v2'`）。不改的話手機要開兩次才會換成新版。
3. 執行 `npm run deploy`。

## 常見問題

| 狀況 | 處理方式 |
|---|---|
| 網頁顯示「伺服器尚未設定 APP_PASSWORD」 | 第 7 步沒做完，或做完後沒有重新部署 |
| 顯示「尚未綁定 D1 資料庫」 | `wrangler.toml` 的 `database_id` 沒填對，改好後重新部署 |
| 上傳時顯示「伺服器錯誤：no such table」或「no such column」 | 資料表沒建好或沒更新到最新，執行 `npm run db:init:remote`（或再執行一次 `setup.bat`） |
| 密碼打錯太多次被鎖 | 等 15 分鐘 |
| 想看線上錯誤訊息 | `npx wrangler pages deployment tail --project-name meme-vault` |
| 用量數字怪怪的 | App 右上角 ⋮ →「重新校正容量」 |
