const { getPublicDashboardUrl } = require('../src/services/PublicDashboardLink');

describe('PublicDashboardLink', () => {
    const originalPublicBaseUrl = process.env.PUBLIC_BASE_URL;

    afterEach(() => {
        if (originalPublicBaseUrl === undefined) {
            delete process.env.PUBLIC_BASE_URL;
        } else {
            process.env.PUBLIC_BASE_URL = originalPublicBaseUrl;
        }
        jest.resetModules();
    });

    test('builds dashboard url from PUBLIC_BASE_URL', () => {
        process.env.PUBLIC_BASE_URL = 'https://stock.blind-glasses.org/';
        jest.resetModules();
        const { getPublicDashboardUrl: getUrl } = require('../src/services/PublicDashboardLink');
        expect(getUrl()).toBe('https://stock.blind-glasses.org/dashboard');
    });
});
