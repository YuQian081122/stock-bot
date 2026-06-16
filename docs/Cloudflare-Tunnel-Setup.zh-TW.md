# Cloudflare Tunnel 公網部署設定

Project Golem 的建議部署方式是：Dashboard/API/Bot webhook 繼續跑在本機 `localhost`，由 Cloudflare Tunnel 提供 HTTPS 公網網址。

## 必填設定

在 `.env` 設定：

```env
PUBLIC_BASE_URL=https://你的網域
GOLEM_BACKEND=gemini-api
GEMINI_API_KEYS=你的 Gemini API Key
DISCORD_TOKEN=你的 Discord Bot Token
DISCORD_ADMIN_ID=你的 Discord 使用者 ID
LINE_CHANNEL_ACCESS_TOKEN=你的 LINE Channel Access Token
LINE_CHANNEL_SECRET=你的 LINE Channel Secret
```

LINE Webhook URL 會是：

```text
https://你的網域/webhooks/line
```

## Cloudflare Tunnel 對應

將 Cloudflare Tunnel 的 public hostname 指到本機 Dashboard：

```text
http://localhost:3000
```

如果開發模式下後端 API 跑在 `3001`，仍由 Next.js 前端負責 `/api` 轉發；公網入口只需要指向 `3000`。

## 安全預設

- Dashboard 遠端存取請設定登入密碼。
- LINE webhook 會用 `LINE_CHANNEL_SECRET` 驗簽。
- Telegram 已列為 legacy，不會出現在一般使用者設定流程。
