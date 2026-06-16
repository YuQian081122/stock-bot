# Stock Helper（股票助手）— 上台報告架構說明

> 專案原名 Project Golem，對外產品定位為 **Stock Helper**：整合 Web Dashboard、LINE Bot、Discord Bot 的股票投資助理。

---

## 1. 一句話介紹

使用者透過 **網頁儀表板** 或 **LINE / Discord** 詢問股票（例如「分析 0050」），系統從 **Yahoo Finance API** 取得報價與 K 線，再經 **Gemini AI**（多 Key 輪替）或本地 **Ollama** 產生中文分析回覆。

---

## 2. 系統架構總覽

```mermaid
flowchart TB
    subgraph 使用者端
        WEB[Web Dashboard<br/>Next.js :3000]
        LINE[LINE 官方帳號]
        DISC[Discord Bot]
    end

    subgraph 後端 Express
        SRV[web-dashboard/server.js]
        API_STOCK[/api/stocks]
        API_CHAT[/api/chat]
        WH_LINE[/webhooks/line]
    end

    subgraph 核心邏輯
        RT[apps/runtime/index.js<br/>handleUnifiedMessage]
        CTX[UniversalContext]
        BRAIN[GolemBrain + ConversationManager]
        AI[AiRoutingService<br/>Gemini Key Pool]
    end

    subgraph 外部服務
        YF[Yahoo Finance JSON API]
        GEM[Google Gemini API]
        OLL[Ollama 本地模型]
        CF[Cloudflare Tunnel<br/>stock.blind-glasses.org]
    end

    WEB --> SRV
    LINE --> CF --> WH_LINE
    DISC --> RT
    WH_LINE --> RT
    SRV --> API_STOCK
    SRV --> API_CHAT
    API_STOCK --> YF
    API_CHAT --> RT
    RT --> CTX --> BRAIN --> AI
    AI --> GEM
    AI --> OLL
    BRAIN --> API_STOCK
```

---

## 3. 啟動流程

| 步驟 | 指令 / 檔案 | 說明 |
|------|-------------|------|
| 1 | `npm start` | 執行 `node apps/runtime/index.js dashboard` |
| 2 | `apps/runtime/index.js` | 載入設定、啟動 Express、綁定 Discord（若已設定 token） |
| 3 | `web-dashboard/server.js` | 掛載 REST API、靜態頁、LINE Webhook |
| 4 | Port **3000** | Dashboard 與 API 同源 |
| 5 | Cloudflare Tunnel | 將 `https://stock.blind-glasses.org` 轉發到本機 3000（LINE Webhook 用） |

---

## 4. 三大使用入口

### 4.1 Web Dashboard

- **路徑**：`web-dashboard/src/app/dashboard/`
- **主要頁面**：`chat`（對話）、`watchlist`（自選股）、`settings`（設定）
- **資料流**：前端 `fetch('/api/stocks/...')` → `web-dashboard/routes/api.stocks.js` → `StockDashboardSnapshot` / `StockApiProviderService`

### 4.2 LINE Bot

- **Webhook**：`POST /webhooks/line`（`web-dashboard/routes/webhooks.line.js`）
- **驗證**：HMAC-SHA256 簽章（`LineGateway.verifyLineSignature`）
- **回覆**：`replyLineMessage` 呼叫 LINE Messaging API
- **綁定帳號**：使用者傳綁定碼 → `LineBindingService` 連結 Dashboard 使用者與 LINE userId

### 4.3 Discord Bot

- **入口**：`apps/runtime/index.js` 的 `client.on('messageCreate')`
- **統一處理**：`handleUnifiedMessage(new UniversalContext('discord', msg, client))`

---

## 5. 訊息處理主幹（最重要）

所有平台最後都匯入 **`handleUnifiedMessage`**（`apps/runtime/index.js`）：

```
使用者文字
  → UniversalContext（統一 reply / chatId / userId 介面）
  → 指令解析（/help、/new、股票代號等）
  → ConversationManager.enqueue（對話佇列，避免並發衝突）
  → GolemBrain.processTurn
       → StockContextService（偵測股票意圖、拉報價）
       → ChatContextAssembler（組 system prompt）
       → AiRoutingService.chat（選 Gemini Key 或 fallback Ollama）
  → ctx.reply(文字) → 各平台送回使用者
```

**LINE 特別注意**：`ctx.reply()` 會**立即**呼叫 LINE Reply API（修復過「佇列未完成就讀 getReplyText 導致無回覆」的問題）。

---

## 6. 股票資料來源與工具

| 功能 | 服務檔案 | 資料來源 |
|------|----------|----------|
| 即時報價 / K 線 | `StockApiProviderService.js` | Yahoo Finance `query1.finance.yahoo.com` |
| 儀表板快照 | `StockDashboardSnapshot.js` | 快取 + 定期 refresh |
| 代號搜尋 | `StockSymbolDirectory.js` | 本地目錄 + Yahoo |
| 新聞 | `StockDashboardSnapshot.fetchStockNews` | Yahoo RSS、Google News RSS、DuckDuckGo、Scrapling |
| 決策建議 | `MarketDecisionEngine.js` | 技術指標 + 規則引擎 |
| 自選股 | `StockWatchlistService.js` | 每使用者 SQLite（`data/users/`，不進 Git） |

**不是 HTML 爬蟲抓股價**：報價走 Yahoo 官方 JSON API；新聞才有多來源聚合。

---

## 7. AI 路由與多 Key

| 設定 | 說明 |
|------|------|
| `GOLEM_BACKEND=ai-api` | 優先雲端 Gemini |
| `GEMINI_API_KEY_1`～`_4` 或 `GEMINI_API_KEYS` | `collectGeminiApiKeys()` 合併去重 |
| `AiRoutingService` | `AiKeyPool` round-robin；429/配額錯誤 → 冷卻 60s 換下一支 Key |
| `AI_LOCAL_FALLBACK_ENABLED` | Gemini 全掛時改叫 `OllamaClient` |

---

## 8. 重要環境變數（`.env`，勿提交 Git）

| 變數 | 用途 |
|------|------|
| `LINE_CHANNEL_SECRET` / `LINE_CHANNEL_ACCESS_TOKEN` | LINE Webhook 驗證與回覆 |
| `PUBLIC_BASE_URL` | 對外網址（綁定連結、OAuth） |
| `GEMINI_API_KEY_*` | AI 分析 |
| `DISCORD_TOKEN` | Discord Bot（選用） |
| `GOLEM_BACKEND` | `ai-api` / `ollama` 等 |

完整範本見 `.env.example`。

---

## 9. 核心檔案對照表（報告可指著講）

| 檔案 | 職責 |
|------|------|
| `apps/runtime/index.js` | 程式進入點、`handleUnifiedMessage`、Discord |
| `web-dashboard/server.js` | Express 組裝、路由註冊 |
| `web-dashboard/routes/webhooks.line.js` | LINE Webhook |
| `src/bridges/LineGateway.js` | LINE 簽章、事件正規化、Reply/Push API |
| `web-dashboard/routes/api.stocks.js` | 股票 REST API |
| `src/services/StockDashboardSnapshot.js` | 快照與新聞 |
| `src/services/AiRoutingService.js` | AI Key 池與 fallback |
| `src/core/GolemBrain.js` | 單輪對話推理 |
| `src/core/UniversalContext.js` | 跨平台上下文抽象 |
| `src/config/index.js` | 設定集中管理 |

---

## 10. 部署與 LINE 設定檢查清單

1. LINE Developers → Messaging API Channel（非 LINE Login）
2. Webhook URL：`https://<你的網域>/webhooks/line`，Use webhook **ON**
3. 關閉「自動回應訊息」，開啟「聊天」
4. `.env` 填入 Channel Secret / Access Token
5. `npm start` + Tunnel 指向 3000
6. LINE Manager 按 **Verify** → 應回 200；`GET /webhooks/line` 回 Cannot GET 屬正常（僅 POST）

---

## 11. 示範腳本建議（上台 5 分鐘）

1. **開 Dashboard** → 自選股頁看 0050、2330 報價（說明 Yahoo API + 快取）
2. **Chat 頁** → 輸入「分析 0050」→ 展示 AI 回覆與資料引用
3. **手機 LINE** → 同一問題 → 展示跨平台同一套 `handleUnifiedMessage`
4. **設定頁** → 展示 Gemini 多 Key、`GOLEM_BACKEND`（可講配額輪替）
5. **架構圖**（本文件第 2 節）收尾

---

## 12. 關於程式註解

專案含 **300+** 個 `.js` 檔。為維護可讀性，**已在 LINE / 股票 / AI 核心鏈路加上 JSDoc 註解**；其餘模組請以本文件與各服務檔名為索引。若需擴充註解，建議按「報告第 9 節」檔案優先順序進行。

---

*文件版本：2026-06-14，對應 Stock Helper / project-golem-main 工作區。*
