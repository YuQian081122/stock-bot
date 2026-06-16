const express = require('express');
const { getUserAuthService } = require('../../src/services/UserAuthService');
const { auditSecurityEvent } = require('../server/security');

const COOKIE_NAME = 'golem_auth_token';

function setAuthCookie(res, token, maxAgeMs) {
    res.cookie(COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: false,
        path: '/',
        maxAge: maxAgeMs,
    });
}

function clearAuthCookie(res) {
    res.clearCookie(COOKIE_NAME, { path: '/' });
}

module.exports = function registerAuthRoutes(server) {
    const router = express.Router();
    const authService = getUserAuthService();

    router.post('/api/auth/register', async (req, res) => {
        try {
            const user = await authService.register(req.body || {});
            const token = server.createAuthSession(req, { userId: user.id, username: user.username });
            setAuthCookie(res, token, server.authSessionTtlMs);
            auditSecurityEvent(server, 'user_registered', req, { userId: user.id, username: user.username });
            return res.json({ success: true, user });
        } catch (error) {
            auditSecurityEvent(server, 'user_register_failed', req, { reason: error.message });
            return res.status(400).json({ success: false, error: error.message });
        }
    });

    router.post('/api/auth/login', async (req, res) => {
        try {
            const user = await authService.login(req.body || {});
            const token = server.createAuthSession(req, { userId: user.id, username: user.username });
            setAuthCookie(res, token, server.authSessionTtlMs);
            auditSecurityEvent(server, 'user_login', req, { userId: user.id, username: user.username });
            return res.json({ success: true, user });
        } catch (error) {
            auditSecurityEvent(server, 'user_login_failed', req, { reason: error.message });
            return res.status(401).json({ success: false, error: error.message });
        }
    });

    router.post('/api/auth/logout', (req, res) => {
        const token = server.resolveAuthToken(req);
        server.invalidateAuthSession(token);
        clearAuthCookie(res);
        auditSecurityEvent(server, 'user_logout', req);
        return res.json({ success: true });
    });

    router.get('/api/auth/me', (req, res) => {
        const user = server.getCurrentUser(req);
        return res.json({ authenticated: !!user, user });
    });

    return router;
};
