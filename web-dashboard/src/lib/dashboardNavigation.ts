export function normalizeDashboardPath(value: string) {
    if (value === "/dashboard/") return "/dashboard";
    return value.length > 1 ? value.replace(/\/$/, "") : value;
}

export function toStaticDashboardHref(path: string) {
    const normalized = normalizeDashboardPath(path);
    if (normalized === "/dashboard") return "/dashboard/";
    return `${normalized}/`;
}

/** 與設定／管理員相同：走過場動畫的 dashboard 路徑 */
export const TRANSITION_NAV_PATHS = new Set(["/dashboard/settings", "/dashboard/admin"]);

export function usesDashboardTransition(href: string) {
    return TRANSITION_NAV_PATHS.has(normalizeDashboardPath(href));
}

export function isLoginDashboardPath(pathname: string) {
    return normalizeDashboardPath(pathname) === "/dashboard/login";
}
