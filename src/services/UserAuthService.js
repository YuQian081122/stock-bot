const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_DB_PATH = path.join(process.cwd(), 'data', 'auth', 'users.sqlite');
let sqlite3Instance = null;
let defaultService = null;

function getSqlite3() {
    if (sqlite3Instance) return sqlite3Instance;
    sqlite3Instance = require('sqlite3').verbose();
    return sqlite3Instance;
}

function cleanUsername(value) {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_.-]/g, '')
        .slice(0, 32);
}

function nowIso() {
    return new Date().toISOString();
}

function promisifyDb(db) {
    return {
        run(sql, params = []) {
            return new Promise((resolve, reject) => {
                db.run(sql, params, function onRun(error) {
                    if (error) reject(error);
                    else resolve(this);
                });
            });
        },
        get(sql, params = []) {
            return new Promise((resolve, reject) => {
                db.get(sql, params, (error, row) => {
                    if (error) reject(error);
                    else resolve(row || null);
                });
            });
        },
    };
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
    return new Promise((resolve, reject) => {
        crypto.scrypt(String(password || ''), salt, 64, (error, derivedKey) => {
            if (error) reject(error);
            else resolve(`scrypt$${salt}$${derivedKey.toString('hex')}`);
        });
    });
}

async function verifyPassword(password, storedHash) {
    const [scheme, salt, hash] = String(storedHash || '').split('$');
    if (scheme !== 'scrypt' || !salt || !hash) return false;
    const candidate = await hashPassword(password, salt);
    const candidateHash = Buffer.from(candidate.split('$')[2] || '', 'hex');
    const stored = Buffer.from(hash, 'hex');
    return candidateHash.length === stored.length && crypto.timingSafeEqual(candidateHash, stored);
}

function normalizeUser(row) {
    if (!row) return null;
    return {
        id: row.id,
        username: row.username,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

class UserAuthService {
    constructor(options = {}) {
        this.dbPath = options.dbPath || DEFAULT_DB_PATH;
        this.db = null;
        this.sql = null;
        this.readyPromise = null;
    }

    async init() {
        if (this.readyPromise) return this.readyPromise;
        this.readyPromise = (async () => {
            fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
            const sqlite3 = getSqlite3();
            this.db = new sqlite3.Database(this.dbPath);
            this.sql = promisifyDb(this.db);
            await this.sql.run('PRAGMA journal_mode = WAL;');
            await this.sql.run('PRAGMA synchronous = NORMAL;');
            await this.sql.run(`
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    username TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
            `);
        })();
        return this.readyPromise;
    }

    async register({ username, password } = {}) {
        await this.init();
        const normalized = cleanUsername(username);
        if (normalized.length < 3) {
            throw new Error('ID 至少需要 3 個字元，只能使用英文、數字、底線、點與連字號。');
        }
        if (String(password || '').length < 6) {
            throw new Error('密碼至少需要 6 個字元。');
        }
        const existing = await this.sql.get('SELECT id FROM users WHERE username = ?', [normalized]);
        if (existing) throw new Error('這個 ID 已經被使用。');
        const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const timestamp = nowIso();
        const passwordHash = await hashPassword(password);
        await this.sql.run(
            'INSERT INTO users (id, username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
            [id, normalized, passwordHash, timestamp, timestamp]
        );
        return this.getUserById(id);
    }

    async login({ username, password } = {}) {
        await this.init();
        const normalized = cleanUsername(username);
        const row = await this.sql.get('SELECT * FROM users WHERE username = ?', [normalized]);
        if (!row) throw new Error('ID 或密碼不正確。');
        const ok = await verifyPassword(password, row.password_hash);
        if (!ok) throw new Error('ID 或密碼不正確。');
        return normalizeUser(row);
    }

    async getUserById(id) {
        await this.init();
        const row = await this.sql.get('SELECT * FROM users WHERE id = ?', [String(id || '')]);
        return normalizeUser(row);
    }
}

function getUserAuthService(options = {}) {
    if (options.dbPath) return new UserAuthService(options);
    if (!defaultService) defaultService = new UserAuthService();
    return defaultService;
}

module.exports = {
    UserAuthService,
    getUserAuthService,
    cleanUsername,
    hashPassword,
    verifyPassword,
};
