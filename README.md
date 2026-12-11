# 圖庫（私人梗圖資料庫）

只給自己用的梗圖庫：Android Chrome 加到主畫面當 App 用，快速搜尋後直接分享原始檔到 LINE、Discord。
全部跑在 Cloudflare 免費方案：Pages（前端 + Functions 後端）、R2（圖片）、D1（metadata）。

## 想要一個自己的圖庫？

每個人裝的都是**自己的**圖庫：圖片、密碼都放在你自己的 Cloudflare 帳號（免費方案），跟其他人完全分開。

1. 註冊 [Cloudflare](https://dash.cloudflare.com/sign-up) 帳號（免費）。
2. 下載 **[meme-vault-main.zip](https://github.com/shakihanzo/meme-vault/archive/refs/heads/main.zip)**，解壓縮。
3. 雙擊裡面的 `setup.bat`，照畫面指示：在瀏覽器按「Allow」授權、設定密碼。其他都會自動完成，最後會顯示你的網址。
4. 手機 Chrome 打開網址 → 登入 → ⋮ →「加到主畫面」。

詳細說明（含 Mac、改密碼、更新）：[START-HERE.txt](START-HERE.txt)。手動部署：[docs/DEPLOY.md](docs/DEPLOY.md)。測試清單：[docs/TESTING.md](docs/TESTING.md)。

**更新到新版**：重新下載上面的 zip、解壓縮、雙擊 `setup.bat`。圖片和密碼都會保留。

---

## 檔案結構

```
meme-vault/
├─ wrangler.toml                 Cloudflare 設定：專案名稱、靜態檔目錄、R2 / D1 綁定
├─ migrations/                   D1 資料表定義（wrangler D1 migrations，只會套用還沒套用過的）
│  ├─ 0001_init.sql              初始資料表
│  ├─ 0002_emotions.sql          新增情緒欄位
│  └─ 0003_custom_emotions.sql   自訂情緒資料表
├─ package.json                  npm 指令（setup / dev / deploy / db:init）與 wrangler 版本
├─ .dev.vars.example             本機開發用密碼範本（複製成 .dev.vars）
├─ .gitignore
├─ START-HERE.txt                給第一次安裝的人看的說明
├─ setup.bat                     一鍵安裝／更新（Windows）
├─ change-password.bat           更改登入密碼（Windows）
├─ scripts/
│  ├─ make-icons.mjs             產生 PWA 圖示（純 Node，不需套件）
│  ├─ setup.mjs                  一鍵安裝：建立 R2／D1／Pages、設定密碼、部署（可重複執行）
│  └─ launch.cmd                 確認有 Node.js 22+（沒有就用 winget 安裝）再執行 setup.mjs
├─ lib/                          後端共用程式（被 functions 匯入，不會變成網址）
│  ├─ emotions.js                自訂情緒：名稱檢查、改名／刪除時同步更新所有圖
│  ├─ auth.js                    密碼比對、HMAC 簽章 session cookie、自動續期
│  ├─ http.js                    JSON 回應、錯誤格式、同源（CSRF）檢查
│  ├─ memes.js                   常數（9 GB 上限、允許格式）、資料清理、容量預留
│  ├─ r2.js                      從 R2 讀圖並加上 Cache-Control / ETag
│  ├─ share.js                   分享連結的簽章產生與驗證
│  └─ encoding.js                base64url 工具
├─ functions/                    Pages Functions：檔案路徑 = 網址路徑
│  ├─ api/
│  │  ├─ _middleware.js          所有 /api/* 的關卡：同源檢查、登入驗證、續期、錯誤處理
│  │  ├─ login.js                POST /api/login（含防暴力破解）
│  │  ├─ logout.js               POST /api/logout
│  │  ├─ memes/index.js          GET 列表＋用量；POST 上傳原圖（串流寫入 R2）
│  │  ├─ memes/[id]/index.js     PATCH 改描述／標籤／情緒；DELETE 刪除
│  │  ├─ memes/[id]/thumb.js     PUT 上傳／重建縮圖
│  │  ├─ memes/[id]/link.js      GET 取得這張圖的公開分享連結
│  │  ├─ emotions/index.js       POST 新增自訂情緒
│  │  ├─ emotions/[id].js        PATCH 修改、DELETE 刪除自訂情緒
│  │  └─ stats/recalc.js         POST 依資料表重新計算總用量
│  └─ img/
│     ├─ _middleware.js          所有 /img/* 都要先登入
│     ├─ thumb/[id].js           GET 縮圖
│     └─ orig/[id].js            GET 原圖（原始格式，GIF 仍是動圖）
│  └─ s/[name].js                GET 公開分享連結（不用登入，靠網址裡的簽章）
└─ public/                       前端靜態檔（直接部署，沒有建置步驟）
   ├─ index.html                 單頁：登入、網格、檢視、編輯、上傳、設定
   ├─ styles.css                 樣式（深色／淺色跟隨系統）
   ├─ sw.js                      Service worker：快取前端檔、縮圖、列表
   ├─ manifest.webmanifest       PWA 設定（名稱「圖庫」、圖示、standalone）
   ├─ _headers                   靜態檔安全標頭（CSP 等）
   ├─ _routes.json               只有 /api/*、/img/*、/s/* 會呼叫 Functions，靜態檔不耗額度
   ├─ icons/                     PWA 圖示（192、512、maskable 512）
   └─ js/
      ├─ app.js                  主程式：畫面、搜尋、補詞模式、檢視、編輯、上傳
      ├─ api.js                  呼叫後端 API（原圖用 XHR 取得上傳進度）
      ├─ search.js               本機搜尋（AND、不分大小寫、#標籤完全比對）
      ├─ image.js                canvas 產生 webp 縮圖、轉 PNG（剪貼簿用）
      ├─ media.js                分享（Web Share）、下載、複製到剪貼簿
      ├─ tag-input.js            標籤輸入元件
      ├─ emotions.js             內建 12 種情緒＋自訂情緒、情緒選擇按鈕
      └─ util.js                 DOM、格式化、提示訊息、檔案格式偵測
```

## 資料表設計

詳見 [migrations/](migrations/) 裡各檔案的註解。重點：

| 表 | 用途 | 設計理由 |
|---|---|---|
| `memes` | 每張圖一列 | 標籤存成 JSON 陣列：搜尋全在前端，後端從不需要「依標籤查詢」，免 JOIN、編輯只寫一列。R2 key 由 id 推得（`orig/<id>`、`thumb/<id>`），不必另存。`thumb_v` 是縮圖版本，放進縮圖網址 `?v=`，重建縮圖時快取自動失效。`emotions` 是情緒（JSON 陣列），和一般標籤分開存。 |
| `stats` | 總用量（只有 id=1 一列） | 上傳時用 `UPDATE … WHERE total_bytes + ? <= 上限` 原子預留空間，不會因同時上傳而超額；失敗會退回。 |
| `custom_emotions` | 自訂情緒（emoji＋名稱） | 每張圖存的是情緒名稱，所以改名、刪除時在同一個交易裡更新所有用到它的圖（SQLite JSON 函式）。名稱不可和內建或其他自訂情緒重複。 |
| `login_attempts` | 登入失敗次數 | 每個 IP 15 分鐘內失敗 5 次就鎖住（回 429）。 |

## 重要設計

- **登入**：單一密碼（secret `APP_PASSWORD`）。cookie 為 `HttpOnly; Secure; SameSite=Lax`，有效 400 天（Chrome 上限），剩 30 天內自動續期。換掉 `SESSION_SECRET` 就能讓所有裝置登出。
- **上傳**：原圖以原始位元組串流寫入 R2，不經轉檔、不解析 multipart（免費方案每個請求只有 10ms CPU）。縮圖在手機上用 canvas 產生（GIF 取第一格）後另外上傳。
- **容量**：原圖＋縮圖合計超過 9×10⁹ bytes 就拒絕。單檔上限是 Cloudflare 免費方案的單次請求 100 MB。
- **分享**：檢視時就把原圖下載成 Blob，按「分享」立刻呼叫 `navigator.share({ files })`，不支援就改下載。
- **複製**：瀏覽器剪貼簿只支援 PNG，所以 JPG／WebP 會轉成 PNG，**GIF 會變成靜態圖**（App 會提示）。要動圖請用「分享」。
- **複製連結**：檢視畫面的「連結」或電腦右鍵選單的「複製連結」，會複製一個不用登入就能看那一張原圖的網址（`/s/<id>.<簽章>.gif`）。貼到 Discord 時，Discord 會自己去抓圖並顯示，**GIF 仍是動圖**。簽章只有伺服器算得出來，猜不到其他圖的網址，也看不到列表。要讓所有已發出的連結失效，設定或更換 secret `SHARE_SECRET`（沒設定時沿用 `SESSION_SECRET`）。注意：Discord 會把抓到的圖快取在它自己的伺服器上，連結失效後已貼出的圖可能還會顯示一陣子。
- **網格上直接複製原圖**：手機長按圖片約半秒、放開手指即複製（剪貼簿寫入必須發生在使用者操作的當下，所以在放開時才寫）；電腦按右鍵會出現自訂選單，選「複製圖片（原圖）」。瀏覽器內建右鍵選單的「複製圖片」只會複製畫面上的縮圖，所以改用自訂選單。
- **從剪貼簿上傳**：上傳視窗的「📋 從剪貼簿貼上」（`navigator.clipboard.read`，第一次會詢問權限），或在「長按 →貼上」框框貼上；電腦上任何地方按 Ctrl+V 也可以。剪貼簿只放得下靜態圖，所以只適合一般圖片，GIF 請用「選擇圖片」。
- **情緒標籤**：12 種情緒（😄 開心、🤣 好笑、😡 生氣、😢 難過、😲 驚訝、🤔 疑惑、😱 害怕、🙄 嫌棄、😅 尷尬、🙃 無奈、🥰 溫暖、😏 挑釁），上傳或編輯時手動點選，可複選，**都不選就是沒有情緒標籤**。主畫面搜尋框旁的「情緒 ▾」下拉選單可複選篩選：情緒之間是 OR（符合任一個就顯示），和搜尋文字之間是 AND。在檢視畫面點情緒，會把它加進篩選。內建清單在 `public/js/emotions.js`；emoji 都選 Windows 10 也能顯示的版本。
- **自訂情緒**：在任何情緒按鈕區最後的「＋ 自訂」，或 ⋮ →「自訂情緒」，輸入 emoji 和名稱（例如 😇 平靜）新增，存在伺服器，手機和電腦共用。從編輯／上傳畫面新增時，會自動幫那張圖選上。可以修改（改名時所有已標記的圖一起改）或刪除（從所有圖移除這個情緒，圖片本身不會被刪）。最多 50 個。
- **補詞模式**：搜不到時點狀態列的連結 → 顯示全部 → 點那張右上角的筆 → 「把『剛才的字詞』加成標籤」→ 儲存後自動用那些字詞再搜一次確認。
- **不使用描述欄位**：上傳與編輯畫面只有標籤。資料庫仍保留 `description` 欄位；舊資料若已有描述，仍可被搜尋，編輯時會顯示「描述（舊資料）」方便清掉。
- **上傳清單**：新加入的圖片放最上面（由上到下 = 由新到舊）；貼上圖片後游標自動跳到那張的標籤框。上傳時從最舊的開始傳，所以傳完後網格最上面就是最後貼上的那張。
- **快取**：圖片回應 `Cache-Control: private, max-age=31536000, immutable`；service worker 快取前端檔、縮圖與列表（離線時可瀏覽縮圖）。

## 外部服務限制（查證結果，2026-12）

| 項目 | 內容 | 狀態 |
|---|---|---|
| R2 免費額度 | 每月 10 GB-月儲存、100 萬次 Class A（寫入）、1,000 萬次 Class B（讀取）；超過後 Class A $4.50／百萬、Class B $0.36／百萬；流量免費；刪除免費 | 已查證（[R2 pricing](https://developers.cloudflare.com/r2/pricing/)） |
| Workers／Functions 免費 | 每日 10 萬次請求（UTC 0 點重置），超過回 Error 1027；每請求 CPU 10ms；記憶體 128 MB | 已查證（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)） |
| 請求 body 上限 | 免費方案 100 MB | 已查證（同上） |
| Pages 靜態檔 | 免費無限；呼叫 Functions 的請求計入 Workers 額度 | 已查證（[Pages Functions pricing](https://developers.cloudflare.com/pages/functions/pricing/)） |
| D1 免費 | 每日讀 500 萬列、寫 10 萬列；2026-09-01 起超過會直接失敗到 UTC 0 點 | 已查證（[D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)） |
| D1 免費儲存上限 | 印象中 5 GB（本專案只會用到 KB 等級） | **需要查證** |
| Chrome Web Share 可分享 .gif | Chromium 原始碼的允許清單含 `.gif`、`.webp` | 已查證（[share_service_impl.cc](https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/webshare/share_service_impl.cc)） |
| 剪貼簿圖片格式 | 標準只支援 `image/png` | 已查證（[web.dev async clipboard](https://web.dev/articles/async-clipboard)） |
| 啟用 R2 是否必須綁付款方式 | 是（官方流程要求） | **需要查證**（以儀表板實際畫面為準） |
| `navigator.share` 使用者手勢時限 | 約 5 秒；本專案已先下載好檔案來避開 | **需要查證** |
| LINE、Discord 收到的 GIF 是否仍為動圖 | 取決於對方 App | **需要實測**（見測試清單） |
| Discord 對直接圖片網址的 embed | 大小上限、是否隱藏網址文字 | **需要實測** |
| LINE 對圖片網址的預覽 | 可能只顯示預覽卡片，不是動圖 | **需要實測** |

用量估算：50 張圖，第一次開啟約 51 次 Functions 請求（列表 + 縮圖）；之後縮圖都從手機快取讀，每次開啟約 1～2 次。離每日 10 萬次很遠。

## 本機開發

```powershell
npm install
copy .dev.vars.example .dev.vars    # 再編輯密碼與 SESSION_SECRET
npm run db:init:local
npm run dev                         # http://localhost:8788
```

Windows 若出現 `SQLITE_CANTOPEN`，通常是專案路徑太深，超過 Windows 路徑長度上限。把專案移到較短的路徑（例如 `C:\dev\meme-vault`），或在兩個指令都加上 `--persist-to C:\wstate`。
