# LINE Binding and Daily Stock Digest Design

## Goal

Add LINE account binding to Stock Helper so each logged-in dashboard user can connect their LINE account and receive the same proactive stock digest experience as Discord.

The system must not ask users to manually type a LINE Messaging API user ID, because normal LINE users cannot easily see that value. Instead, Stock Helper will generate a short binding code in the dashboard, and the LINE webhook will capture the real `lineUserId` when the user sends that code to the bot.

## Scope

This design covers:

- Dashboard LINE binding flow.
- LINE webhook binding-code handling.
- LINE daily digest preferences and up to five selected watchlist stocks.
- Immediate preview push after saving valid LINE digest settings.
- Daily 12:00 Asia/Taipei proactive LINE push.
- Shared account-binding lookup so future Discord and LINE passive queries can read the same dashboard watchlist.

This design does not cover:

- LINE Login OAuth.
- Group or room push delivery.
- Rich Flex Message layouts. Initial delivery will use plain text digest messages.
- Full LINE official account-linking API. This can replace the deep-link binding flow later if stronger account-linking security is needed.

## User Flow

1. The user logs into the Stock Helper dashboard.
2. The user opens Settings > Alerts.
3. In the LINE Bot card, the user clicks "Bind with LINE".
4. The dashboard generates a short code such as `LINE-8K2FQ9`, then opens LINE with a prefilled message like `bind LINE-8K2FQ9`.
5. The user adds the LINE Official Account as a friend if needed.
6. The user sends the prefilled binding text in LINE.
7. The LINE webhook receives the message and reads `event.source.userId`.
8. The backend validates the binding code, stores `lineUserId` on that dashboard user's notification preferences, and marks the code used.
9. The LINE Bot replies that the Stock Helper account is bound.
10. The dashboard shows LINE as bound and lets the user select up to five watchlist symbols for daily LINE digest delivery.
11. When valid LINE digest settings are saved, the system sends one immediate preview digest.
12. Every day at 12:00 Asia/Taipei, the system pushes the selected stock digest to bound LINE users with daily digest enabled.

## Data Model

Add LINE fields to `notifications` in each user's preferences:

```json
{
  "lineUserId": "Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "lineLinkedAt": "2026-06-15T13:00:00.000Z",
  "lineDailyDigest": true,
  "lineDigestSymbols": ["2330.TW", "AAPL"]
}
```

Add a binding-code store under user data or dashboard data:

```json
{
  "code": "LINE-8K2FQ9",
  "dashboardUserId": "codextest",
  "createdAt": "2026-06-15T12:45:00.000Z",
  "expiresAt": "2026-06-15T13:15:00.000Z",
  "usedAt": null
}
```

Binding codes expire after 30 minutes. A user can regenerate a new code, which invalidates older unused codes for that dashboard user.

## Backend Components

### LineBindingService

Responsibilities:

- Generate binding codes.
- Store binding records.
- Validate code format and expiration.
- Resolve a binding code to a dashboard user.
- Save `lineUserId` and `lineLinkedAt` to that user's preferences.
- Prevent replay by marking codes used.

### LineDigestService

Responsibilities:

- Find users with `lineUserId`, `lineDailyDigest`, and selected `lineDigestSymbols`.
- Reuse the existing stock digest formatting and market data collection where possible.
- Send LINE push messages through LINE Messaging API.

If practical, digest construction should be extracted from `DiscordDigestService` into a shared stock digest service so Discord and LINE do not drift.

### LINE Webhook Route

The existing `web-dashboard/routes/webhooks.line.js` should intercept binding messages before normal AI chat handling.

Supported binding patterns:

- `bind LINE-8K2FQ9`
- `bind 8K2FQ9`
- `line LINE-8K2FQ9`
- `line 8K2FQ9`

When a binding message succeeds, the bot replies with a short success message and does not send the message to the AI handler.

When the code is invalid or expired, the bot replies with a clear failure message and asks the user to generate a new code in the dashboard.

### LINE Deep Link

The first implementation will use a fast deep-link binding flow instead of LINE's official account-linking API.

Dashboard behavior:

1. User clicks "Bind with LINE".
2. Backend creates a short-lived binding code.
3. Frontend opens LINE with the binding text prefilled.
4. User manually sends the message in LINE.
5. Webhook completes the binding.

The exact URL format should be implemented conservatively and tested on the user's target device. If a direct Official Account chat deep link is unreliable, the dashboard must fall back to showing the binding code and a copy button.

This flow is acceptable for the first version because the code is short-lived, single-use, and tied to the logged-in dashboard user. LINE's official account-linking API can replace it later if stronger account-linking security is needed.

## Dashboard UI

The LINE Bot card should show:

- Current state: `Not linked`, `Waiting for binding`, or `Linked`.
- "Add LINE friend" button using the configured add-friend URL.
- "Bind with LINE" button that creates a code and opens LINE with the binding text prefilled.
- Binding instruction text and copyable code while a code is active, used as fallback if the deep link does not open correctly.
- Optional "Unlink LINE" button after binding.
- A watchlist selector identical in behavior to Discord:
  - Shows all current watchlist symbols.
  - Allows up to five selections.
  - Shows `x/5`.
  - Disables the daily digest toggle until at least one symbol is selected.
- A "Send daily digest at 12:00 Taipei time" checkbox for LINE.

The save button should save both Discord and LINE alert preferences. It should send preview messages only for channels that have a valid bound identity and selected symbols.

## Account Binding Lookup

The current Discord issue shows that proactive digest delivery can read dashboard preferences, but passive bot queries such as "what is my watchlist?" may still use the chat-platform identity and report an empty list.

After LINE binding is added, introduce one shared lookup path:

- Given `platform = line` and `lineUserId`, find the dashboard user.
- Given `platform = discord` and `discordUserId`, find the dashboard user.
- Bot passive queries should use the resolved dashboard user's watchlist and preferences.

This prevents LINE and Discord from having separate behavior for proactive and passive stock features.

## Error Handling

- Missing LINE channel access token: show LINE as not fully available in the dashboard and skip push attempts with logs.
- Invalid binding code: reply with a clear LINE message.
- Expired binding code: reply and ask the user to regenerate a code.
- LINE user blocks the bot or push fails: log the failure and keep preferences unchanged.
- Empty selected symbols: disable daily push.
- More than five selected symbols: normalize to the first five unique symbols.

## Testing

Add focused tests for:

- Binding-code generation, expiration, and replay prevention.
- LINE webhook binding message detection.
- Saving `lineUserId` into the correct dashboard user's preferences.
- LINE digest target discovery.
- Immediate LINE preview push.
- Daily LINE digest dispatch skipping users without binding or symbols.
- Shared identity lookup for passive bot watchlist access.

## Verification

Implementation should be verified with:

- Targeted Jest tests for binding and digest services.
- `npm run build`.
- In-app browser CUA verification:
  - Generate a LINE binding code from Settings > Alerts.
  - Confirm LINE section renders states correctly.
  - Select up to five watchlist symbols.
  - Confirm daily digest checkbox enables only after selecting at least one symbol.

Actual LINE push testing should only be done after the user confirms they want a real message sent to their LINE account.

## Self Review

- No placeholder requirements remain.
- The design uses webhook-derived LINE user IDs, not manually entered user IDs.
- Proactive push and passive bot queries are both covered through shared dashboard identity binding.
- Scope is limited to one-to-one LINE user binding and plain text stock digests.
