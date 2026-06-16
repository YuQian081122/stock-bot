# Stock Helper 維護導覽

這份文件用來快速定位 Stock Helper 的主要修改位置。目標是讓後續新增功能時不要到處亂找檔案，也避免同一套邏輯在多個頁面重複實作。

## 啟動與登入

- 啟動指令：在專案根目錄執行 `npm.cmd run dashboard`
- 前端入口：`web-dashboard/src/app/layout.tsx`
- Dashboard 版面與側邊欄：`web-dashboard/src/app/dashboard/layout.tsx`
- 登入 / 註冊頁：`web-dashboard/src/app/dashboard/login/page.tsx`
- 登入 API：`web-dashboard/routes/api.auth.js`

## 股票資料

- 首頁市場總覽：`web-dashboard/src/app/dashboard/components/MarketOverview.tsx`
- 關注清單頁：`web-dashboard/src/app/dashboard/watchlist/page.tsx`
- 股票搜尋頁：`web-dashboard/src/app/dashboard/stocks/page.tsx`
- 共用圖表元件：`web-dashboard/src/app/dashboard/components/StockTrendChart.tsx`
- 股票顯示 helper：`web-dashboard/src/lib/stocks/display.ts`
- 股票 API routes：`web-dashboard/routes/api.stocks.js`
- 關注清單 SQLite service：`src/services/StockWatchlistService.js`
- 外部股票 API provider service：`src/services/StockProviderService.js`

新增或修改股票顯示規則時，優先改 `web-dashboard/src/lib/stocks/display.ts`。例如台股 / 美股判斷、分區名稱、英文模式股票名稱顯示、漲跌顏色都應集中在這裡。

## AI 聊天

- AI 聊天頁：`web-dashboard/src/app/dashboard/chat/page.tsx`
- 聊天 API：`web-dashboard/routes/api.chat.js`
- 多聊天室 SQLite service：`src/services/ChatSessionService.js`
- Agent profile service：`src/services/AgentProfileService.js`
- AI backend 測試 / 設定相關 API：`web-dashboard/routes/api.system.js`

若要調整「@ 股票引用」的前端體驗，優先看 `chat/page.tsx`。若要調整聊天室儲存、標題生成、上下文隔離，優先看 `ChatSessionService.js`。

## 設定頁

- 使用者設定頁：`web-dashboard/src/app/dashboard/settings/page.tsx`
- 管理員設定頁：`web-dashboard/src/app/dashboard/admin/page.tsx`
- 使用者偏好 API：`web-dashboard/routes/api.user.js`
- 使用者偏好 service：`src/services/UserPreferencesService.js`
- 股票 provider API：`web-dashboard/routes/api.stocks.js`
- AI provider 設定 API：`web-dashboard/routes/api.system.js`
- Skills API：`web-dashboard/routes/api.skills.js`
- Skills 索引與同步：`src/services/SkillIndexManager.js`

一般使用者設定頁只放使用者真的會操作的內容：個人偏好、AI 增強、提醒通知。不要把股票 API provider、LINE/Discord token、webhook、Cloudflare、本地模型 URL、MCP、embedding、driver、底層 runtime 放回一般設定頁。

管理員設定頁才放部署型內容：公開網址、LINE 加好友連結、Discord 邀請連結、股票 API 備援供應商。正式展示前可用 `.env` 的 `ADMIN_USERNAMES` 指定管理員帳號，預設 `admin,test` 方便本機測試。

## Skills

- 使用者提示詞技能建立入口：`web-dashboard/src/app/dashboard/settings/page.tsx`
- Skills API：`web-dashboard/routes/api.skills.js`
- Skills package 輸出位置：依 API 內的 skill package 路徑設定為準
- Skills 索引：`src/services/SkillIndexManager.js`

目前使用者新增 Skills 的方向是「提示詞技能」，不開放任意 JS 執行。這樣比較適合專題展示，也比較容易除錯。

## UI 與動畫

- 啟動畫面：`web-dashboard/src/components/BootScreen.tsx`
- 共用 loading / panel 動畫：`web-dashboard/src/components/GolemLoading.tsx`
- Dashboard 轉場 overlay：`web-dashboard/src/app/dashboard/layout.tsx`
- K 線 / 折線 / 成交量動畫：`web-dashboard/src/app/dashboard/components/StockTrendChart.tsx`

要維持流暢感時，優先採用「快取先顯示、背景更新、動畫替換」的模式，不要讓新聞或較慢 API 阻塞股票切換。

## Cloudflare 與公網

- Cloudflare Tunnel 文件：`docs/Cloudflare-Tunnel-Setup.zh-TW.md`
- 後端公網網址設定：`.env` 的 `PUBLIC_BASE_URL`

建議使用子網域，例如 `stock.blind-glasses.org`。Cloudflare DNS 可設為 CNAME 指向 Tunnel 產生的 `*.cfargotunnel.com`，並開啟 Proxy。前端一般設定頁不顯示公網網址，避免使用者誤改。

## 驗證指令

常用檢查：

```powershell
npm.cmd run arch:check
npm.cmd test -- tests\ChatSessionService.test.js --runInBand
cd web-dashboard
npm.cmd run build
```

主要頁面 smoke：

- `/dashboard`
- `/dashboard/watchlist`
- `/dashboard/stocks`
- `/dashboard/chat`
- `/dashboard/settings`
- `/dashboard/login`

## 參考連結

- Next.js App Router：https://nextjs.org/docs/app
- React state：https://react.dev/reference/react/useState
- SVG animation：https://developer.mozilla.org/en-US/docs/Web/SVG/Element/animate
- Intl.NumberFormat：https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/NumberFormat
- Recharts Tooltip：https://recharts.org/en-US/api/Tooltip
