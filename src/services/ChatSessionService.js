const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let sqlite3Instance = null;

const DEFAULT_SESSION_TITLE = '新的對話';
const LEGACY_DEFAULT_TITLES = new Set([
    DEFAULT_SESSION_TITLE,
    '新對話',
    '?啣?閰?',
    '?啁???閮?',
]);

function getSqlite3() {
    if (sqlite3Instance) return sqlite3Instance;
    sqlite3Instance = require('sqlite3').verbose();
    return sqlite3Instance;
}

function nowIso() {
    return new Date().toISOString();
}

function safeJsonParse(value, fallback) {
    if (!value) return fallback;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
}

function stringifyJson(value) {
    if (value === undefined || value === null) return null;
    return JSON.stringify(value);
}

function normalizeTitle(value, fallback = DEFAULT_SESSION_TITLE) {
    const title = String(value || '').replace(/\s+/g, ' ').trim();
    return title ? title.slice(0, 40) : fallback;
}

function isDefaultTitle(value) {
    const title = normalizeTitle(value, '');
    return !title || LEGACY_DEFAULT_TITLES.has(title);
}

function createSessionTitleFromMessage(message) {
    const cleaned = String(message || '')
        .replace(/【股票引用資料】[\s\S]*$/m, '')
        .replace(/股票引用資料[\s\S]*$/m, '')
        .replace(/https?:\/\/\S+/g, '')
        .replace(/[@#`*_>[\]{}()]/g, '')
        .replace(/[，。！？；：,.!?;:|/\\]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    if (!cleaned) return '投資討論';
    const firstClause = cleaned.split(/\s+/).slice(0, 8).join(' ').trim();
    return (firstClause || cleaned).slice(0, 18);
}

class ChatSessionService {
    constructor(options = {}) {
        const dataDir = options.dataDir || path.join(process.cwd(), 'data', 'chat');
        this.dbPath = options.dbPath || path.join(dataDir, 'sessions.sqlite');
        this.dbDir = path.dirname(this.dbPath);
        this.db = null;
        this.ready = false;
        this.initPromise = null;
    }

    async init() {
        if (this.ready) return;
        if (this.initPromise) return this.initPromise;
        this.initPromise = new Promise((resolve, reject) => {
            if (!fs.existsSync(this.dbDir)) fs.mkdirSync(this.dbDir, { recursive: true });
            const sqlite3 = getSqlite3();
            this.db = new sqlite3.Database(this.dbPath, (openError) => {
                if (openError) {
                    reject(openError);
                    return;
                }
                this.db.serialize(() => {
                    this.db.run('PRAGMA journal_mode = WAL;');
                    this.db.run('PRAGMA synchronous = NORMAL;');
                    this.db.run(`
                        CREATE TABLE IF NOT EXISTS chat_sessions (
                            id TEXT PRIMARY KEY,
                            golem_id TEXT NOT NULL,
                            title TEXT NOT NULL,
                            pinned INTEGER NOT NULL DEFAULT 0,
                            archived INTEGER NOT NULL DEFAULT 0,
                            deleted INTEGER NOT NULL DEFAULT 0,
                            created_at TEXT NOT NULL,
                            updated_at TEXT NOT NULL,
                            last_message_at TEXT
                        );
                    `);
                    this.db.run(`
                        CREATE TABLE IF NOT EXISTS chat_messages (
                            id TEXT PRIMARY KEY,
                            session_id TEXT NOT NULL,
                            golem_id TEXT NOT NULL,
                            role TEXT NOT NULL,
                            content TEXT NOT NULL,
                            attachments_json TEXT,
                            stock_refs_json TEXT,
                            is_thinking INTEGER NOT NULL DEFAULT 0,
                            created_at TEXT NOT NULL,
                            FOREIGN KEY(session_id) REFERENCES chat_sessions(id)
                        );
                    `);
                    this.db.run('CREATE INDEX IF NOT EXISTS idx_chat_sessions_golem ON chat_sessions(golem_id, deleted, pinned, last_message_at);');
                    this.db.run('CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, created_at);', (error) => {
                        if (error) {
                            reject(error);
                            return;
                        }
                        this.ready = true;
                        resolve();
                    });
                });
            });
        });
        return this.initPromise;
    }

    run(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.run(sql, params, function callback(error) {
                if (error) reject(error);
                else resolve({ lastID: this.lastID, changes: this.changes });
            });
        });
    }

    all(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.all(sql, params, (error, rows) => {
                if (error) reject(error);
                else resolve(rows || []);
            });
        });
    }

    get(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.get(sql, params, (error, row) => {
                if (error) reject(error);
                else resolve(row || null);
            });
        });
    }

    normalizeSession(row) {
        return {
            id: row.id,
            golemId: row.golem_id,
            title: row.title,
            pinned: row.pinned === 1,
            archived: row.archived === 1,
            deleted: row.deleted === 1,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            lastMessageAt: row.last_message_at,
        };
    }

    normalizeMessage(row) {
        return {
            id: row.id,
            sessionId: row.session_id,
            golemId: row.golem_id,
            role: row.role,
            content: row.content,
            attachments: safeJsonParse(row.attachments_json, []),
            stockRefs: safeJsonParse(row.stock_refs_json, []),
            isThinking: row.is_thinking === 1,
            createdAt: row.created_at,
        };
    }

    async createSession({ golemId = 'golem_A', title = DEFAULT_SESSION_TITLE, pinned = false } = {}) {
        await this.init();
        const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const createdAt = nowIso();
        await this.run(`
            INSERT INTO chat_sessions (id, golem_id, title, pinned, archived, deleted, created_at, updated_at, last_message_at)
            VALUES (?, ?, ?, ?, 0, 0, ?, ?, NULL)
        `, [id, String(golemId || 'golem_A'), normalizeTitle(title), pinned ? 1 : 0, createdAt, createdAt]);
        return this.getSession(id);
    }

    async ensureSession({ sessionId, golemId = 'golem_A', title = DEFAULT_SESSION_TITLE } = {}) {
        await this.init();
        if (sessionId) {
            const existing = await this.getSession(sessionId);
            if (existing && !existing.deleted) return existing;
        }
        return this.createSession({ golemId, title });
    }

    async getSession(id) {
        await this.init();
        const row = await this.get('SELECT * FROM chat_sessions WHERE id = ?', [id]);
        return row ? this.normalizeSession(row) : null;
    }

    async listSessions(golemId = 'golem_A') {
        await this.init();
        const rows = await this.all(`
            SELECT * FROM chat_sessions
            WHERE golem_id = ? AND deleted = 0
            ORDER BY pinned DESC, COALESCE(last_message_at, updated_at) DESC, created_at DESC
        `, [String(golemId || 'golem_A')]);
        return rows.map((row) => this.normalizeSession(row));
    }

    async updateSession(id, patch = {}) {
        await this.init();
        const existing = await this.getSession(id);
        if (!existing || existing.deleted) throw new Error(`Chat session not found: ${id}`);
        const title = patch.title !== undefined ? normalizeTitle(patch.title, existing.title) : existing.title;
        const pinned = patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : (existing.pinned ? 1 : 0);
        const archived = patch.archived !== undefined ? (patch.archived ? 1 : 0) : (existing.archived ? 1 : 0);
        const updatedAt = nowIso();
        await this.run(`
            UPDATE chat_sessions SET title = ?, pinned = ?, archived = ?, updated_at = ?
            WHERE id = ?
        `, [title, pinned, archived, updatedAt, id]);
        return this.getSession(id);
    }

    async deleteSession(id) {
        await this.init();
        const existing = await this.getSession(id);
        if (!existing) throw new Error(`Chat session not found: ${id}`);
        await this.run('UPDATE chat_sessions SET deleted = 1, updated_at = ? WHERE id = ?', [nowIso(), id]);
        return { success: true, id };
    }

    async addMessage({ sessionId, golemId = 'golem_A', role, content, attachments = [], stockRefs = [], isThinking = false } = {}) {
        await this.init();
        if (!sessionId) throw new Error('sessionId is required');
        if (!role) throw new Error('role is required');
        const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const createdAt = nowIso();
        await this.run(`
            INSERT INTO chat_messages (id, session_id, golem_id, role, content, attachments_json, stock_refs_json, is_thinking, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            id,
            sessionId,
            String(golemId || 'golem_A'),
            String(role),
            String(content || ''),
            stringifyJson(attachments),
            stringifyJson(stockRefs),
            isThinking ? 1 : 0,
            createdAt,
        ]);
        await this.run(`
            UPDATE chat_sessions SET updated_at = ?, last_message_at = ? WHERE id = ?
        `, [createdAt, createdAt, sessionId]);
        return this.getMessage(id);
    }

    async getMessage(id) {
        await this.init();
        const row = await this.get('SELECT * FROM chat_messages WHERE id = ?', [id]);
        return row ? this.normalizeMessage(row) : null;
    }

    async listMessages(sessionId, limit = 200) {
        await this.init();
        const options = limit && typeof limit === 'object' ? limit : { limit };
        const safeLimit = Math.max(1, Math.min(Number(options.limit) || 200, 1000));
        const scopedGolemId = options.golemId ? String(options.golemId) : '';
        const where = scopedGolemId ? 'WHERE session_id = ? AND golem_id = ?' : 'WHERE session_id = ?';
        const params = scopedGolemId ? [sessionId, scopedGolemId, safeLimit] : [sessionId, safeLimit];
        const rows = await this.all(`
            SELECT * FROM chat_messages
            ${where}
            ORDER BY created_at ASC
            LIMIT ?
        `, params);
        return rows.map((row) => this.normalizeMessage(row));
    }

    async buildSessionContext(sessionId, limit = 12) {
        const options = limit && typeof limit === 'object' ? limit : { limit };
        const safeLimit = Math.max(1, Math.min(Number(options.limit) || 12, 50));
        const messages = await this.listMessages(sessionId, { limit: 200, golemId: options.golemId });
        const recent = messages.filter((item) => !item.isThinking).slice(-safeLimit);
        if (!recent.length) return '';
        return recent.map((item) => {
            const roleLabel = item.role === 'assistant' ? 'AI' : item.role === 'user' ? '使用者' : '系統';
            return `${roleLabel}: ${item.content}`.slice(0, 1200);
        }).join('\n');
    }

    async maybeAutoTitle(sessionId, message) {
        const session = await this.getSession(sessionId);
        if (!session || session.deleted) return session;
        if (!isDefaultTitle(session.title)) return session;
        return this.updateSession(sessionId, { title: createSessionTitleFromMessage(message) });
    }
}

let singleton = null;

function getChatSessionService(options = {}) {
    if (!singleton || options.fresh) singleton = new ChatSessionService(options);
    return singleton;
}

module.exports = {
    ChatSessionService,
    getChatSessionService,
    createSessionTitleFromMessage,
    DEFAULT_SESSION_TITLE,
};
