const { CONFIG } = require('../config');

function getPublicDashboardUrl() {
    const base = String(CONFIG.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
    if (!base) return '';
    return `${base}/dashboard`;
}

module.exports = {
    getPublicDashboardUrl,
};
