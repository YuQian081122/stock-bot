<div align="center">
  <h1>Stock Helper</h1>
  <p><strong>股票智慧助理 — 台股行情、AI 對話、Discord / LINE 機器人，一站整合。</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Node.js-20~22-3C873A?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="node" />
    <img src="https://img.shields.io/badge/Dashboard-Next.js-black?style=for-the-badge&logo=nextdotjs" alt="dashboard" />
    <img src="https://img.shields.io/badge/AI-Gemini%20API%20%7C%20Ollama-blue?style=for-the-badge" alt="ai" />
  </p>

  <p>
    <a href="https://github.com/YuQian081122"><strong>GitHub · YuQian081122</strong></a>
    ·
    <a href="https://github.com/YuQian081122/stock-bot"><strong>stock-bot</strong></a>
  </p>
</div>

---

## 這是什麼

**Stock Helper**（股票智慧助理）是以 [Project Golem](https://github.com/Arvincreator/project-golem) 為底層架構改寫的投資助理系統。  
重點不是通用 AI 維運台，而是讓你能：

- 在 **Web Dashboard** 看行情、管理關注清單、搜尋個股
- 用 **AI 聊天** 詢問台股／ETF（支援上下文與股票資料注入）
- 透過 **Discord / LINE** 機器人取得相同品質的回覆
- 以 **Gemini API** 或本機 **Ollama** 驅動大腦，並可設定 **公網 HTTPS** 入口

---

## 主要功能

| 功能 | 說明 |
| --- | --- |
| 行情總覽 | 首頁顯示市場概況與關注標的 |
| 關注清單 | 台股 watchlist、K 線、新聞摘要 |
| 股票搜尋 | 代號搜尋與行情摘要 |
| AI 聊天 | Stock Helper 身分、投資問題才走結構化分析 |
| Discord / LINE | 與 Web 共用聊天上下文組裝邏輯 |
| 系統設定 | API 金鑰、公網網址、通知與偏好 |
| 管理員 | 進階系統狀態（`/dashboard/admin`） |

---

## Dashboard 路由（現行）

| 路徑 | 用途 |
| --- | --- |
| `/dashboard` | 行情總覽 |
| `/dashboard/watchlist` | 關注清單 |
| `/dashboard/stocks` | 股票搜尋 |
| `/dashboard/chat` | AI 聊天 |
| `/dashboard/settings` | 設定 |
| `/dashboard/admin` | 管理員 |
| `/dashboard/login` | 登入 |

本機預設：`http://localhost:3000/dashboard`

---

## 快速開始

### 1. 環境需求

- Node.js `>=20 <23`
- npm
- （選用）Ollama、Cloudflare Tunnel 或反向代理

### 2. 安裝

```bash
git clone <你的-repo-url>
cd project-golem-main
npm install
cd web-dashboard && npm install && cd ..
```

### 3. 設定環境變數

```bash
cp .env.example .env
```

至少設定：

```env
GOLEM_BACKEND=ai-api
GEMINI_API_KEYS=你的金鑰
GEMINI_API_MODEL=gemini-2.5-flash

# 公網入口（選用，例如 Cloudflare Tunnel）
PUBLIC_BASE_URL=https://你的網域

# Discord（選用）
DC_TOKEN=你的_Discord_Bot_Token
```

### 4. 建置並啟動

```bash
npm run build
npm start
```

瀏覽器開啟 `http://localhost:3000/dashboard` 完成初始化。

---

## 常用指令

### npm

| 指令 | 說明 |
| --- | --- |
| `npm start` | 啟動 runtime + Web Dashboard |
| `npm run dashboard` | 同 `npm start`（別名） |
| `npm run build` | 建置 Next.js Dashboard |
| `npm run doctor` | 環境健康檢查 |
| `npm test` | 執行 Jest 單元測試 |
| `npm run dev` | 開發模式（nodemon） |

### 機器人（管理員）

| 指令 | 說明 |
| --- | --- |
| `/help` | 查看可用指令 |
| `/dashboard` | 顯示本地與公網控制台網址 |
| `/new` | 開新對話 |

---

## AI 後端

### Gemini API（預設，建議）

```env
GOLEM_BACKEND=ai-api
GEMINI_API_KEYS=key1,key2
GEMINI_API_MODEL=gemini-2.5-flash
```

### Ollama（本機）

```env
GOLEM_BACKEND=ollama
GOLEM_OLLAMA_BASE_URL=http://127.0.0.1:11434
GOLEM_OLLAMA_BRAIN_MODEL=qwen3:8b
```

---

## 專案結構

```text
project-golem-main/
├── apps/runtime/           # 核心啟動（Discord / LINE / 佇列）
├── src/                    # 大腦、服務、橋接器
├── web-dashboard/          # Next.js Dashboard + API routes
├── packages/               # protocol、memory 等共享模組
├── scripts/                # doctor、runtime-check 等維運腳本
├── tests/                  # Jest 單元測試
└── .env.example            # 環境變數範本
```

---

## 開發與變更紀錄

- 開發變更紀錄：`.codex/change.md`
- 架構檢查：`npm run arch:check`

---

## 授權

底層 Project Golem 採 **Source-Available Non-Commercial** 授權。  
請參考 [LICENSE](LICENSE) 與 [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)。

---

## 維護者

**[YuQian081122](https://github.com/YuQian081122)**

本專案在 Arvin Chen 的 Project Golem 基礎上，聚焦 **Stock Helper 投資助理** 體驗改版與維護。
