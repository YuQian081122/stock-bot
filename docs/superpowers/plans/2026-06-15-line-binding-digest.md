# LINE Binding Digest Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build LINE account binding and daily stock digest push so dashboard users can bind LINE via a prefilled message deep link and receive the same proactive stock notifications as Discord.

**Architecture:** Add focused services for LINE binding, LINE push delivery, and platform account lookup. Reuse the existing digest formatting/data collection from `DiscordDigestService` first, then keep Discord and LINE delivery split by sender function. Dashboard settings will call new user APIs to generate binding links and save LINE digest preferences.

**Tech Stack:** Node.js CommonJS services, Express routes, Next.js/React settings page, Jest targeted tests, LINE Messaging API reply/push endpoints.

---

## File Structure

- Create `src/services/LineBindingService.js`: binding code generation, storage, validation, and preference linking.
- Create `src/services/LineDigestService.js`: LINE target discovery and digest push using shared digest formatting.
- Create `src/services/PlatformAccountLinkService.js`: lookup dashboard user by Discord or LINE platform identity for passive bot queries.
- Modify `src/services/UserPreferencesService.js`: add LINE notification fields and normalization.
- Modify `src/bridges/LineGateway.js`: add `pushLineMessage`.
- Modify `web-dashboard/routes/api.user.js`: add binding-code, LINE status, LINE preview, and unlink APIs.
- Modify `web-dashboard/routes/webhooks.line.js`: intercept `bind` / `line` binding messages before AI handling.
- Modify `src/managers/AutonomyManager.js`: call LINE daily digest at 12:00 Asia/Taipei next to Discord daily digest.
- Modify `web-dashboard/src/app/dashboard/settings/page.tsx`: LINE binding UI, deep-link launch, LINE symbol selector and daily toggle.
- Add tests:
  - `tests/LineBindingService.test.js`
  - `tests/LineDigestService.test.js`
  - `tests/PlatformAccountLinkService.test.js`
  - update `tests/UserPreferencesService.test.js`
  - update `tests/LineGateway.test.js`

---

### Task 1: LINE Preference Normalization

**Files:**
- Modify: `src/services/UserPreferencesService.js`
- Test: `tests/UserPreferencesService.test.js`

- [ ] **Step 1: Write the failing test**

Add this test to `tests/UserPreferencesService.test.js`:

```js
test('normalizes LINE alert settings to one user id and at most five stock symbols', () => {
    const prefs = normalizePreferences({
        notifications: {
            lineUserId: ' U1234567890abcdef1234567890abcdef ',
            lineLinkedAt: '2026-06-15T12:00:00.000Z',
            lineDailyDigest: true,
            lineDigestSymbols: ['2330.tw', 'NVDA', 'AAPL', 'TSM', '0050.TW', 'MSFT', 'NVDA', ''],
        },
    });

    expect(prefs.notifications.lineUserId).toBe('U1234567890abcdef1234567890abcdef');
    expect(prefs.notifications.lineLinkedAt).toBe('2026-06-15T12:00:00.000Z');
    expect(prefs.notifications.lineDailyDigest).toBe(true);
    expect(prefs.notifications.lineDigestSymbols).toEqual(['2330.TW', 'NVDA', 'AAPL', 'TSM', '0050.TW']);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```powershell
npm test -- tests\UserPreferencesService.test.js --runInBand
```

Expected: FAIL because `lineUserId`, `lineLinkedAt`, `lineDailyDigest`, and `lineDigestSymbols` are not normalized yet.

- [ ] **Step 3: Add normalization**

In `DEFAULT_PREFERENCES.notifications`, add:

```js
lineUserId: '',
lineLinkedAt: '',
lineDailyDigest: false,
lineDigestSymbols: [],
```

In `normalizePreferences`, add:

```js
const lineUserIdMatch = String(next.notifications.lineUserId || '').trim().match(/^U[a-fA-F0-9]{16,64}$/);
next.notifications.lineUserId = lineUserIdMatch ? lineUserIdMatch[0] : '';
const linkedAt = String(next.notifications.lineLinkedAt || '').trim();
next.notifications.lineLinkedAt = linkedAt && !Number.isNaN(Date.parse(linkedAt)) ? linkedAt : '';
next.notifications.lineDailyDigest = !!next.notifications.lineDailyDigest;
next.notifications.lineDigestSymbols = normalizeDigestSymbols(next.notifications.lineDigestSymbols);
```

- [ ] **Step 4: Run test to verify it passes**

Run:

```powershell
npm test -- tests\UserPreferencesService.test.js --runInBand
```

Expected: PASS.

---

### Task 2: LINE Binding Service

**Files:**
- Create: `src/services/LineBindingService.js`
- Test: `tests/LineBindingService.test.js`

- [ ] **Step 1: Write failing tests**

Create `tests/LineBindingService.test.js`:

```js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { LineBindingService, parseLineBindingText } = require('../src/services/LineBindingService');

describe('LineBindingService', () => {
    let root;

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'line-bind-'));
    });

    test('generates a short lived binding code and invalidates older codes for the user', () => {
        const service = new LineBindingService({ bindingRoot: root, now: () => new Date('2026-06-15T12:00:00.000Z') });
        const first = service.createBinding('alice');
        const second = service.createBinding('alice');

        expect(first.code).toMatch(/^LINE-[A-Z0-9]{6}$/);
        expect(second.code).toMatch(/^LINE-[A-Z0-9]{6}$/);
        expect(second.code).not.toBe(first.code);
        expect(service.resolveCode(first.code)).toBeNull();
        expect(service.resolveCode(second.code).dashboardUserId).toBe('alice');
    });

    test('binds a LINE user id once and marks the code used', () => {
        const prefsPath = path.join(root, 'users', 'alice', 'preferences', 'settings.json');
        const service = new LineBindingService({
            bindingRoot: path.join(root, 'bindings'),
            userDataRoot: path.join(root, 'users'),
            now: () => new Date('2026-06-15T12:00:00.000Z'),
        });
        const binding = service.createBinding('alice');
        const result = service.bindLineUser(binding.code, 'U1234567890abcdef1234567890abcdef');

        expect(result.success).toBe(true);
        const prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
        expect(prefs.notifications.lineUserId).toBe('U1234567890abcdef1234567890abcdef');
        expect(service.bindLineUser(binding.code, 'U1234567890abcdef1234567890abcdef').success).toBe(false);
    });

    test('rejects expired binding code', () => {
        let now = new Date('2026-06-15T12:00:00.000Z');
        const service = new LineBindingService({ bindingRoot: root, now: () => now });
        const binding = service.createBinding('alice');
        now = new Date('2026-06-15T12:31:00.000Z');

        expect(service.resolveCode(binding.code)).toBeNull();
    });

    test('parses supported LINE binding messages', () => {
        expect(parseLineBindingText('bind LINE-8K2FQ9')).toBe('LINE-8K2FQ9');
        expect(parseLineBindingText('bind 8K2FQ9')).toBe('LINE-8K2FQ9');
        expect(parseLineBindingText('line LINE-8K2FQ9')).toBe('LINE-8K2FQ9');
        expect(parseLineBindingText('hello')).toBe('');
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```powershell
npm test -- tests\LineBindingService.test.js --runInBand
```

Expected: FAIL because `LineBindingService` does not exist.

- [ ] **Step 3: Implement service**

Create `src/services/LineBindingService.js` with:

```js
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { UserPreferencesService } = require('./UserPreferencesService');

const DEFAULT_BINDING_ROOT = path.join(process.cwd(), 'data', 'line-bindings');
const DEFAULT_USER_DATA_ROOT = path.join(process.cwd(), 'data', 'users');
const CODE_TTL_MS = 30 * 60 * 1000;

function normalizeCode(value) {
    const raw = String(value || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (/^[A-Z0-9]{6}$/.test(raw)) return `LINE-${raw}`;
    if (/^LINE-[A-Z0-9]{6}$/.test(raw)) return raw;
    return '';
}

function parseLineBindingText(text) {
    const match = String(text || '').trim().match(/^(?:bind|line)\s+(LINE-)?([A-Z0-9]{6})$/i);
    if (!match) return '';
    return `LINE-${match[2].toUpperCase()}`;
}

class LineBindingService {
    constructor(options = {}) {
        this.bindingRoot = options.bindingRoot || DEFAULT_BINDING_ROOT;
        this.userDataRoot = options.userDataRoot || DEFAULT_USER_DATA_ROOT;
        this.now = options.now || (() => new Date());
        this.randomBytes = options.randomBytes || crypto.randomBytes;
    }

    createBinding(dashboardUserId) {
        const userId = String(dashboardUserId || '').trim();
        if (!userId) throw new Error('Missing dashboard user ID');
        fs.mkdirSync(this.bindingRoot, { recursive: true });
        this.invalidateUserBindings(userId);

        const code = this.createCode();
        const now = this.now();
        const record = {
            code,
            dashboardUserId: userId,
            createdAt: now.toISOString(),
            expiresAt: new Date(now.getTime() + CODE_TTL_MS).toISOString(),
            usedAt: null,
        };
        fs.writeFileSync(this.recordPath(code), JSON.stringify(record, null, 2), 'utf8');
        return record;
    }

    createCode() {
        for (let attempt = 0; attempt < 20; attempt += 1) {
            const raw = this.randomBytes(4).toString('hex').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6).padEnd(6, '0');
            const code = `LINE-${raw}`;
            if (!fs.existsSync(this.recordPath(code))) return code;
        }
        throw new Error('Failed to create unique LINE binding code');
    }

    invalidateUserBindings(dashboardUserId) {
        if (!fs.existsSync(this.bindingRoot)) return;
        for (const file of fs.readdirSync(this.bindingRoot)) {
            if (!file.endsWith('.json')) continue;
            const fullPath = path.join(this.bindingRoot, file);
            try {
                const record = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
                if (record.dashboardUserId === dashboardUserId && !record.usedAt) {
                    record.usedAt = this.now().toISOString();
                    record.invalidatedAt = record.usedAt;
                    fs.writeFileSync(fullPath, JSON.stringify(record, null, 2), 'utf8');
                }
            } catch {
                continue;
            }
        }
    }

    resolveCode(inputCode) {
        const code = normalizeCode(inputCode);
        if (!code) return null;
        const fullPath = this.recordPath(code);
        if (!fs.existsSync(fullPath)) return null;
        try {
            const record = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
            if (record.usedAt) return null;
            if (Date.parse(record.expiresAt) <= this.now().getTime()) return null;
            return record;
        } catch {
            return null;
        }
    }

    bindLineUser(inputCode, lineUserId) {
        const cleanLineUserId = String(lineUserId || '').trim();
        if (!/^U[a-fA-F0-9]{16,64}$/.test(cleanLineUserId)) return { success: false, error: 'invalid_line_user_id' };
        const record = this.resolveCode(inputCode);
        if (!record) return { success: false, error: 'invalid_or_expired_code' };

        const preferencesPath = path.join(this.userDataRoot, record.dashboardUserId, 'preferences', 'settings.json');
        const service = new UserPreferencesService({ filePath: preferencesPath });
        const prefs = service.getPreferences();
        prefs.notifications.lineUserId = cleanLineUserId;
        prefs.notifications.lineLinkedAt = this.now().toISOString();
        service.savePreferences(prefs);

        record.usedAt = this.now().toISOString();
        record.lineUserId = cleanLineUserId;
        fs.writeFileSync(this.recordPath(record.code), JSON.stringify(record, null, 2), 'utf8');
        return { success: true, dashboardUserId: record.dashboardUserId };
    }

    recordPath(code) {
        return path.join(this.bindingRoot, `${normalizeCode(code)}.json`);
    }
}

module.exports = {
    LineBindingService,
    parseLineBindingText,
    normalizeCode,
    CODE_TTL_MS,
};
```

- [ ] **Step 4: Run test to verify it passes**

Run:

```powershell
npm test -- tests\LineBindingService.test.js --runInBand
```

Expected: PASS.

---

### Task 3: LINE Gateway Push API

**Files:**
- Modify: `src/bridges/LineGateway.js`
- Test: `tests/LineGateway.test.js`

- [ ] **Step 1: Write failing test**

Add to `tests/LineGateway.test.js`:

```js
test('pushLineMessage sends a LINE push request', async () => {
    const { pushLineMessage } = require('../src/bridges/LineGateway');
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ ok: true });
    try {
        await expect(pushLineMessage('U1234567890abcdef1234567890abcdef', 'hello', 'token')).resolves.toBe(true);
        expect(global.fetch).toHaveBeenCalledWith(
            'https://api.line.me/v2/bot/message/push',
            expect.objectContaining({
                method: 'POST',
                headers: expect.objectContaining({ Authorization: 'Bearer token' }),
            })
        );
    } finally {
        global.fetch = originalFetch;
    }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```powershell
npm test -- tests\LineGateway.test.js --runInBand
```

Expected: FAIL because `pushLineMessage` is not exported.

- [ ] **Step 3: Add push function**

In `src/bridges/LineGateway.js`, add:

```js
async function pushLineMessage(lineUserId, text, channelAccessToken) {
    const token = String(channelAccessToken || '').trim();
    const to = String(lineUserId || '').trim();
    if (!token || !to) return false;
    const response = await fetch('https://api.line.me/v2/bot/message/push', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            to,
            messages: [{ type: 'text', text: String(text || '').slice(0, 4500) }],
        }),
    });
    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`LINE push failed (${response.status}): ${body.slice(0, 200)}`);
    }
    return true;
}
```

Export it from `module.exports`.

- [ ] **Step 4: Run test to verify it passes**

Run:

```powershell
npm test -- tests\LineGateway.test.js --runInBand
```

Expected: PASS.

---

### Task 4: LINE Digest Service

**Files:**
- Create: `src/services/LineDigestService.js`
- Test: `tests/LineDigestService.test.js`

- [ ] **Step 1: Write failing tests**

Create `tests/LineDigestService.test.js`:

```js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { LineDigestService } = require('../src/services/LineDigestService');

function writePrefs(root, userId, notifications) {
    const file = path.join(root, userId, 'preferences', 'settings.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ notifications }, null, 2));
}

describe('LineDigestService', () => {
    test('discovers users with LINE digest enabled and selected symbols', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'line-digest-'));
        writePrefs(root, 'alice', {
            lineUserId: 'U1234567890abcdef1234567890abcdef',
            lineDailyDigest: true,
            lineDigestSymbols: ['2330.TW', 'NVDA'],
        });
        writePrefs(root, 'bob', {
            lineUserId: 'U2234567890abcdef1234567890abcdef',
            lineDailyDigest: false,
            lineDigestSymbols: ['AAPL'],
        });

        const service = new LineDigestService({ userDataRoot: root });
        expect(service.listDigestTargets()).toEqual([
            {
                userId: 'alice',
                lineUserId: 'U1234567890abcdef1234567890abcdef',
                symbols: ['2330.TW', 'NVDA'],
            },
        ]);
    });

    test('sends an immediate digest to the configured LINE user', async () => {
        const sent = [];
        const service = new LineDigestService({
            fetchStockContexts: async () => [{
                symbol: 'NVDA',
                yahooSymbol: 'NVDA',
                name: 'NVIDIA',
                quote: { yahooSymbol: 'NVDA', name: 'NVIDIA', price: 100, changePercent: 1.25, currency: 'USD' },
                indicators: { rsi14: 50, macd: 1.2 },
                news: { results: [{ title: 'NVIDIA news' }] },
            }],
            sendLineMessage: async (lineUserId, text) => sent.push({ lineUserId, text }),
        });

        const result = await service.sendImmediateDigest({
            lineUserId: 'U1234567890abcdef1234567890abcdef',
            symbols: ['NVDA'],
            generatedAt: '2026-06-15T04:00:00.000Z',
        });

        expect(result).toEqual({ sent: true, count: 1 });
        expect(sent[0].lineUserId).toBe('U1234567890abcdef1234567890abcdef');
        expect(sent[0].text).toContain('NVDA');
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```powershell
npm test -- tests\LineDigestService.test.js --runInBand
```

Expected: FAIL because `LineDigestService` does not exist.

- [ ] **Step 3: Implement service**

Create `src/services/LineDigestService.js`:

```js
const { DiscordDigestService, formatDigestMessage, MAX_SYMBOLS } = require('./DiscordDigestService');

class LineDigestService extends DiscordDigestService {
    constructor(options = {}) {
        super(options);
        this.sendLineMessage = options.sendLineMessage || null;
    }

    listDigestTargets() {
        if (!this.fsExists()) return [];
        const fs = require('fs');
        const path = require('path');
        const { normalizePreferences } = require('./UserPreferencesService');
        return fs.readdirSync(this.userDataRoot, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => {
                const settingsPath = path.join(this.userDataRoot, entry.name, 'preferences', 'settings.json');
                if (!fs.existsSync(settingsPath)) return null;
                try {
                    const prefs = normalizePreferences(JSON.parse(fs.readFileSync(settingsPath, 'utf8')));
                    const notifications = prefs.notifications || {};
                    if (!notifications.lineUserId || !notifications.lineDailyDigest) return null;
                    if (!Array.isArray(notifications.lineDigestSymbols) || notifications.lineDigestSymbols.length === 0) return null;
                    return {
                        userId: entry.name,
                        lineUserId: notifications.lineUserId,
                        symbols: notifications.lineDigestSymbols.slice(0, MAX_SYMBOLS),
                    };
                } catch {
                    return null;
                }
            })
            .filter(Boolean);
    }

    fsExists() {
        return require('fs').existsSync(this.userDataRoot);
    }

    async sendImmediateDigest({ lineUserId, symbols, generatedAt } = {}) {
        if (!lineUserId) throw new Error('Missing LINE user ID');
        const selected = Array.from(new Set((symbols || []).filter(Boolean))).slice(0, MAX_SYMBOLS);
        if (!selected.length) throw new Error('Please select at least one stock');
        if (typeof this.sendLineMessage !== 'function') throw new Error('LINE sender is not available');
        const items = await this.fetchStockContexts(selected);
        const text = formatDigestMessage(items, { generatedAt });
        await this.sendLineMessage(lineUserId, text);
        return { sent: true, count: selected.length };
    }
}

module.exports = { LineDigestService };
```

- [ ] **Step 4: Run test to verify it passes**

Run:

```powershell
npm test -- tests\LineDigestService.test.js --runInBand
```

Expected: PASS.

---

### Task 5: API Routes and LINE Webhook Binding

**Files:**
- Modify: `web-dashboard/routes/api.user.js`
- Modify: `web-dashboard/routes/webhooks.line.js`
- Test: `tests/LineBindingService.test.js`

- [ ] **Step 1: Add APIs**

In `web-dashboard/routes/api.user.js`, import:

```js
const ConfigManager = require('../../src/config/index');
const { LineBindingService } = require('../../src/services/LineBindingService');
const { LineDigestService } = require('../../src/services/LineDigestService');
const { pushLineMessage } = require('../../src/bridges/LineGateway');
```

Add helpers:

```js
function createLineDeepLink(text) {
    const encoded = encodeURIComponent(text);
    return `https://line.me/R/share?text=${encoded}`;
}

function getLineAccessToken() {
    return ConfigManager.CONFIG.LINE_CHANNEL_ACCESS_TOKEN || process.env.LINE_CHANNEL_ACCESS_TOKEN || '';
}
```

Add routes:

```js
router.post('/api/user/line-binding', (req, res) => {
    try {
        const binding = new LineBindingService().createBinding(req.user.id);
        const bindText = `bind ${binding.code}`;
        return res.json({
            success: true,
            code: binding.code,
            bindText,
            expiresAt: binding.expiresAt,
            deepLinkUrl: createLineDeepLink(bindText),
        });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
});

router.post('/api/user/line-digest/preview', async (req, res) => {
    try {
        const service = getPreferencesService(req);
        const prefs = service.getPreferences();
        const notifications = prefs.notifications || {};
        const digest = new LineDigestService({
            sendLineMessage: (lineUserId, text) => pushLineMessage(lineUserId, text, getLineAccessToken()),
        });
        const result = await digest.sendImmediateDigest({
            lineUserId: notifications.lineUserId,
            symbols: notifications.lineDigestSymbols,
        });
        return res.json({ success: true, ...result });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
});

router.delete('/api/user/line-binding', (req, res) => {
    try {
        const service = getPreferencesService(req);
        const prefs = service.getPreferences();
        prefs.notifications.lineUserId = '';
        prefs.notifications.lineLinkedAt = '';
        prefs.notifications.lineDailyDigest = false;
        service.savePreferences(prefs);
        return res.json({ success: true });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
});
```

- [ ] **Step 2: Intercept webhook binding**

In `web-dashboard/routes/webhooks.line.js`, import:

```js
const { LineBindingService, parseLineBindingText } = require('../../src/services/LineBindingService');
```

Inside the events loop before `createLineContext(event, channelAccessToken)`, add:

```js
const bindingCode = parseLineBindingText(event.text);
if (bindingCode) {
    const result = new LineBindingService().bindLineUser(bindingCode, event.userId);
    const reply = result.success
        ? 'LINE binding complete. You can now receive Stock Helper alerts.'
        : 'LINE binding failed or expired. Please generate a new binding link in Stock Helper.';
    await replyLineMessage(event.replyToken, reply, channelAccessToken).catch((error) => {
        console.error('[LINE] binding reply failed:', error.message || error);
    });
    continue;
}
```

- [ ] **Step 3: Run syntax checks**

Run:

```powershell
node --check web-dashboard\routes\api.user.js
node --check web-dashboard\routes\webhooks.line.js
```

Expected: both pass.

---

### Task 6: Dashboard LINE UI

**Files:**
- Modify: `web-dashboard/src/app/dashboard/settings/page.tsx`

- [ ] **Step 1: Add preference fields**

Extend `Preferences.notifications` with:

```ts
lineUserId: string;
lineLinkedAt: string;
lineDailyDigest: boolean;
lineDigestSymbols: string[];
```

Add the same fields to `DEFAULT_PREFERENCES.notifications`.

- [ ] **Step 2: Add UI state and handlers**

Add state:

```ts
const [lineBinding, setLineBinding] = useState<{ code: string; bindText: string; deepLinkUrl: string; expiresAt: string } | null>(null);
```

Add handlers:

```ts
async function startLineBinding() {
    try {
        const data = await apiPostWrite<{ code: string; bindText: string; deepLinkUrl: string; expiresAt: string }>("/api/user/line-binding", {});
        setLineBinding(data);
        window.open(data.deepLinkUrl, "_blank", "noopener,noreferrer");
    } catch (error) {
        toast.error(isEnglish ? "Failed to create LINE binding link" : "LINE 綁定連結建立失敗", error instanceof Error ? error.message : undefined);
    }
}

function toggleLineDigestSymbol(symbolRaw?: string) {
    const symbol = String(symbolRaw || "").trim();
    if (!symbol) return;
    setPreferences((prev) => {
        const current = prev.notifications.lineDigestSymbols || [];
        const exists = current.includes(symbol);
        const nextSymbols = exists ? current.filter((item) => item !== symbol) : current.length >= 5 ? current : [...current, symbol];
        return {
            ...prev,
            notifications: {
                ...prev.notifications,
                lineDigestSymbols: nextSymbols,
                lineDailyDigest: nextSymbols.length > 0 ? prev.notifications.lineDailyDigest : false,
            },
        };
    });
}
```

- [ ] **Step 3: Update save behavior**

In `saveAlertPreferences`, after Discord preview logic, add:

```ts
if (saved.notifications.lineUserId && saved.notifications.lineDigestSymbols.length > 0) {
    await apiPostWrite("/api/user/line-digest/preview", {});
}
```

Toast should mention previews sent when either channel preview sends.

- [ ] **Step 4: Render LINE card controls**

In the LINE Bot card, add:

```tsx
<div className="mt-4 border-t border-border/70 pt-4">
    <div className="flex items-center justify-between gap-3">
        <FieldLabel>{isEnglish ? "LINE binding" : "LINE 綁定"}</FieldLabel>
        <span className={cn("rounded-full px-2 py-1 text-xs", preferences.notifications.lineUserId ? "bg-emerald-500/15 text-emerald-300" : "bg-secondary text-muted-foreground")}>
            {preferences.notifications.lineUserId ? (isEnglish ? "Linked" : "已綁定") : (isEnglish ? "Not linked" : "未綁定")}
        </span>
    </div>
    <button type="button" onClick={() => void startLineBinding()} className="mt-3 inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground">
        {isEnglish ? "Bind with LINE" : "一鍵綁定 LINE"}
    </button>
    {lineBinding && (
        <p className="mt-3 rounded-md border border-dashed border-border px-3 py-2 text-sm text-muted-foreground">
            {isEnglish ? `If LINE did not open, send this message: ${lineBinding.bindText}` : `如果 LINE 沒有自動開啟，請傳送：${lineBinding.bindText}`}
        </p>
    )}
</div>
```

Then add a LINE watchlist selector mirroring the Discord selector but bound to `lineDigestSymbols`, `toggleLineDigestSymbol`, and `lineDailyDigest`.

- [ ] **Step 5: Build**

Run:

```powershell
npm run build
```

Expected: PASS.

---

### Task 7: Daily LINE Digest Scheduler

**Files:**
- Modify: `src/managers/AutonomyManager.js`

- [ ] **Step 1: Add imports**

Add:

```js
const { LineDigestService } = require('../services/LineDigestService');
const { pushLineMessage } = require('../bridges/LineGateway');
```

- [ ] **Step 2: Add check method**

Add method:

```js
async checkDailyLineDigest(now = new Date()) {
    const { dateKey, hour, minute } = this.getTaipeiDateParts(now);
    if (hour !== 12 || minute !== 0) return;
    const stateFile = path.join(ConfigManager.LOG_BASE_DIR, 'line_digest_state.json');
    try {
        if (fs.existsSync(stateFile)) {
            const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
            if (state.lastSentDate === dateKey) return;
        }
    } catch {}
    const accessToken = ConfigManager.CONFIG.LINE_CHANNEL_ACCESS_TOKEN || process.env.LINE_CHANNEL_ACCESS_TOKEN;
    if (!accessToken) return;
    const digest = new LineDigestService({
        sendLineMessage: (lineUserId, text) => pushLineMessage(lineUserId, text, accessToken),
    });
    const results = await digest.sendDailyDigests({ logger: (message) => console.log(message) });
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(stateFile, JSON.stringify({ lastSentDate: dateKey, sentAt: new Date().toISOString(), results }, null, 2));
}
```

Call it after `await this.checkDailyDiscordDigest(now);`:

```js
await this.checkDailyLineDigest(now);
```

- [ ] **Step 3: Syntax check**

Run:

```powershell
node --check src\managers\AutonomyManager.js
```

Expected: PASS.

---

### Task 8: Platform Account Lookup

**Files:**
- Create: `src/services/PlatformAccountLinkService.js`
- Test: `tests/PlatformAccountLinkService.test.js`

- [ ] **Step 1: Write failing test**

Create `tests/PlatformAccountLinkService.test.js`:

```js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PlatformAccountLinkService } = require('../src/services/PlatformAccountLinkService');

test('finds dashboard users by LINE and Discord identity', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'platform-link-'));
    const file = path.join(root, 'alice', 'preferences', 'settings.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({
        notifications: {
            lineUserId: 'U1234567890abcdef1234567890abcdef',
            discordUserId: '959012636329128016',
        },
    }));

    const service = new PlatformAccountLinkService({ userDataRoot: root });
    expect(service.findDashboardUser('line', 'U1234567890abcdef1234567890abcdef')).toBe('alice');
    expect(service.findDashboardUser('discord', '959012636329128016')).toBe('alice');
    expect(service.findDashboardUser('line', 'missing')).toBe('');
});
```

- [ ] **Step 2: Implement service**

Create `src/services/PlatformAccountLinkService.js`:

```js
const fs = require('fs');
const path = require('path');
const { normalizePreferences } = require('./UserPreferencesService');

class PlatformAccountLinkService {
    constructor(options = {}) {
        this.userDataRoot = options.userDataRoot || path.join(process.cwd(), 'data', 'users');
    }

    findDashboardUser(platform, externalUserId) {
        const needle = String(externalUserId || '').trim();
        if (!needle || !fs.existsSync(this.userDataRoot)) return '';
        const field = String(platform).toLowerCase() === 'line' ? 'lineUserId' : String(platform).toLowerCase() === 'discord' ? 'discordUserId' : '';
        if (!field) return '';
        for (const entry of fs.readdirSync(this.userDataRoot, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const settingsPath = path.join(this.userDataRoot, entry.name, 'preferences', 'settings.json');
            if (!fs.existsSync(settingsPath)) continue;
            try {
                const prefs = normalizePreferences(JSON.parse(fs.readFileSync(settingsPath, 'utf8')));
                if ((prefs.notifications || {})[field] === needle) return entry.name;
            } catch {
                continue;
            }
        }
        return '';
    }
}

module.exports = { PlatformAccountLinkService };
```

- [ ] **Step 3: Run tests**

Run:

```powershell
npm test -- tests\PlatformAccountLinkService.test.js --runInBand
```

Expected: PASS.

---

### Task 9: Final Verification

**Files:**
- All touched files.

- [ ] **Step 1: Run targeted tests**

Run:

```powershell
npm test -- tests\UserPreferencesService.test.js tests\LineBindingService.test.js tests\LineGateway.test.js tests\LineDigestService.test.js tests\PlatformAccountLinkService.test.js tests\DiscordDigestService.test.js --runInBand
```

Expected: PASS.

- [ ] **Step 2: Run syntax checks**

Run:

```powershell
node --check src\services\LineBindingService.js
node --check src\services\LineDigestService.js
node --check src\services\PlatformAccountLinkService.js
node --check web-dashboard\routes\api.user.js
node --check web-dashboard\routes\webhooks.line.js
node --check src\managers\AutonomyManager.js
```

Expected: PASS.

- [ ] **Step 3: Build**

Run:

```powershell
npm run build
```

Expected: PASS.

- [ ] **Step 4: Browser CUA check**

Start the dashboard, open `http://localhost:3000/dashboard/settings/` in the in-app browser, then use CUA mouse/keyboard only:

- Login or create local test account.
- Open Settings > Alerts.
- Confirm LINE card shows "Bind with LINE".
- Click "Bind with LINE".
- Confirm binding fallback text appears with `bind LINE-xxxxxx`.
- Confirm LINE watchlist selector can select a stock and updates `1/5`.
- Do not click final save if it would send a real LINE push without user approval.

Expected: UI works and no console-visible app crash occurs.

## Plan Self Review

- Spec coverage: binding code flow, deep link fallback, webhook binding, preferences, immediate preview, daily digest, and shared account lookup are covered.
- Placeholder scan: no implementation steps rely on vague TODOs; each code-writing task includes exact snippets.
- Type consistency: `lineUserId`, `lineLinkedAt`, `lineDailyDigest`, `lineDigestSymbols`, `LineBindingService`, `LineDigestService`, and `PlatformAccountLinkService` are consistently named across tasks.
