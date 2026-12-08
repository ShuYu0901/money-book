# 記帳本

可以加到手機主畫面的記帳網頁 App。資料先存在手機上（沒網路也能記），設定 Supabase 之後會自動在多台裝置之間同步。

## 功能
- **快速記一筆**：按下方 ＋，輸入金額、選分類、日期、備註
- **統計**：各分類排行、每日長條圖（點長條看金額）、近 6 個月比較
- **投資**：記帳時選「投資」（房產、股票、ETF、基金、定存…），不算在支出和預算裡；統計頁看累計的投資分配
- **預算**：每月總預算＋分類預算；用到 80% 顯示「快用完」，超過顯示「已超支」，記帳當下也會提醒
- **設定**：自訂分類與圖示、匯出／匯入備份、匯出 CSV
- **自適應版面**：手機直放、橫放、平板、電腦都會自動調整；左右滑動可以換頁
- **自動更新**：打開 App 時會檢查版號，有新版就自動清快取重新載入（設定頁最下面看得到目前版號）
- **雲端同步**：Supabase 帳號登入，改了就自動同步；離線時先存著，上線再補傳

## 在電腦上試跑
```
python -m http.server 5173
```
然後開 http://localhost:5173

## 設定雲端同步（Supabase，免費方案即可）
1. 到 supabase.com 建一個專案。
2. 左側 **SQL Editor** → 貼上 `supabase/schema.sql` 全部內容 → Run。
3. 左側 **Project Settings → API**，複製 **Project URL** 和 **anon public** key。
4. 打開 App →「設定」→ 貼上這兩個值 → 儲存設定 → 註冊／登入。
   - 如果 Supabase 開著「Confirm email」，註冊後要先到信箱點確認信。
5. 其他裝置用同一組設定和帳號登入，就會看到同樣的資料。

anon key 本來就是公開用的，安全靠資料表的 RLS（每個人只能讀寫自己的資料）。

## 放到網路上給手機用
任何靜態網站空間都可以（GitHub Pages、Netlify、Cloudflare Pages、Vercel），整個資料夾原樣上傳即可，不需要建置。必須是 https 網址才能「加到主畫面」並離線使用。

## 發布新版
1. 改完程式後，把 `version.js` 裡的版號加一（例如 1.1.0 → 1.1.1）。
2. push 到 GitHub，Pages 大約 1 分鐘後更新。
3. 手機打開或切回 App 時就會自動換成新版。

## 匯入舊資料
`data/` 資料夾（個人帳務，不會上傳 GitHub）裡的 `jizhang-import-full.json`，在 App「設定 → 匯入備份檔」選它即可。
`tools/convert_lifelog.py` 可以把 LifeLogger 的匯出檔轉成這個格式。

## 檔案
| 檔案 | 內容 |
|---|---|
| `index.html` / `style.css` | 畫面 |
| `app.js` | 各頁面與記帳流程 |
| `store.js` | 本機資料、匯出匯入 |
| `sync.js` | Supabase 登入與同步 |
| `charts.js` | 每日長條圖、圓餅圖 |
| `version.js` | 版號 |
| `sw.js` / `manifest.webmanifest` | 離線與加到主畫面 |
| `supabase/schema.sql` | 雲端資料表 |
