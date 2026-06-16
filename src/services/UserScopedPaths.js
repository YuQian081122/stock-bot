const path = require('path');

function safeUserId(value) {
    return String(value || 'anonymous')
        .trim()
        .replace(/[^a-zA-Z0-9_.-]/g, '_')
        .slice(0, 80) || 'anonymous';
}

function requireUser(req) {
    if (!req || !req.user || !req.user.id) {
        const error = new Error('請先登入');
        error.statusCode = 401;
        throw error;
    }
    return req.user;
}

function getUserDataPath(userId, ...segments) {
    return path.join(process.cwd(), 'data', 'users', safeUserId(userId), ...segments);
}

function getUserScopedGolemId(req) {
    const user = requireUser(req);
    return `user:${safeUserId(user.id)}`;
}

module.exports = {
    safeUserId,
    requireUser,
    getUserDataPath,
    getUserScopedGolemId,
};
