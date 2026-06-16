const path = require('path');

function requireUser(req, res) {
    const user = req.user || null;
    if (!user?.id) {
        res.status(401).json({ error: '請先登入' });
        return null;
    }
    return user;
}

function userDataPath(userId, ...segments) {
    const safeUserId = String(userId || '').replace(/[^a-zA-Z0-9_.-]/g, '_');
    return path.join(process.cwd(), 'data', 'users', safeUserId, ...segments);
}

function userGolemId(user) {
    return `user:${String(user?.id || 'anonymous')}`;
}

module.exports = {
    requireUser,
    userDataPath,
    userGolemId,
};
