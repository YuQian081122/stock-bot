"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Bell, Bot, Brain, Copy, ExternalLink, Save, Settings2, ShieldCheck } from "lucide-react";
import { apiGet, apiPostWrite, apiPutWrite } from "@/lib/api-client";
import { useToast } from "@/components/ui/toast-provider";
import { useI18n } from "@/components/I18nProvider";
import { cn } from "@/lib/utils";
import { DashboardNavLink } from "@/components/NavigationTransition";
import type { Locale } from "@/lib/i18n/messages";

type SettingsTab = "profile" | "ai" | "notify";
type AiProviderId = "gemini" | "openai" | "deepseek" | "claude";

type Preferences = {
    language: Locale;
    marketFocus: "tw" | "us" | "both";
    homeSymbol: string;
    aiStyle: "beginner" | "summary" | "technical";
    memoryDepth: "short" | "medium" | "long";
    rememberPreferences: boolean;
    notifications: {
        priceAlerts: boolean;
        newsSummary: boolean;
        dailyDigest: boolean;
        frequency: "instant" | "important" | "daily" | "off";
        discordUserId: string;
        discordDailyDigest: boolean;
        discordDigestSymbols: string[];
        lineUserId: string;
        lineLinkedAt: string;
        lineDailyDigest: boolean;
        lineDigestSymbols: string[];
    };
};

type WatchlistItem = {
    id?: number;
    symbol?: string;
    yahooSymbol?: string;
    name?: string;
    market?: string;
};

type WatchlistGroup = {
    id?: number;
    name?: string;
    items?: WatchlistItem[];
};

type AiProviderOption = {
    id: AiProviderId;
    label: string;
    defaultModel: string;
    docs: string;
    models: Array<{ value: string; label: string }>;
};

type SystemConfig = {
    aiApiProvider?: AiProviderId;
    aiApiModel?: string;
    aiApi?: {
        configured?: {
            provider?: AiProviderId;
            model?: string;
            apiKeyConfigured?: boolean;
            apiKeyMasked?: string;
        };
        providers?: AiProviderOption[];
    };
    simpleSetup?: {
        messaging?: { discordConfigured?: boolean; lineConfigured?: boolean };
    };
    lineAddFriendUrl?: string;
    discordInviteUrl?: string;
    localModelFallback?: { enabled?: boolean };
};

type AuthUser = {
    username: string;
    isAdmin?: boolean;
};

const DEFAULT_PREFERENCES: Preferences = {
    language: "zh-TW",
    marketFocus: "both",
    homeSymbol: "",
    aiStyle: "beginner",
    memoryDepth: "medium",
    rememberPreferences: true,
    notifications: {
        priceAlerts: true,
        newsSummary: true,
        dailyDigest: false,
        frequency: "important",
        discordUserId: "",
        discordDailyDigest: false,
        discordDigestSymbols: [],
        lineUserId: "",
        lineLinkedAt: "",
        lineDailyDigest: false,
        lineDigestSymbols: [],
    },
};

const FALLBACK_AI_PROVIDERS: AiProviderOption[] = [
    {
        id: "gemini",
        label: "Gemini",
        defaultModel: "gemini-2.5-flash",
        docs: "https://ai.google.dev/gemini-api/docs/models",
        models: [
            { value: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
            { value: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
            { value: "gemini-3-flash-preview", label: "Gemini 3 Flash Preview" },
            { value: "gemini-3-pro-preview", label: "Gemini 3 Pro Preview" },
        ],
    },
    {
        id: "openai",
        label: "OpenAI / GPT",
        defaultModel: "gpt-4.1-mini",
        docs: "https://platform.openai.com/docs/models",
        models: [
            { value: "gpt-4.1-mini", label: "GPT-4.1 mini" },
            { value: "gpt-4.1", label: "GPT-4.1" },
            { value: "gpt-4o-mini", label: "GPT-4o mini" },
        ],
    },
    {
        id: "deepseek",
        label: "DeepSeek",
        defaultModel: "deepseek-chat",
        docs: "https://api-docs.deepseek.com/",
        models: [
            { value: "deepseek-chat", label: "DeepSeek Chat" },
            { value: "deepseek-reasoner", label: "DeepSeek Reasoner" },
        ],
    },
    {
        id: "claude",
        label: "Claude / Anthropic",
        defaultModel: "claude-sonnet-4-5",
        docs: "https://platform.claude.com/docs/en/about-claude/models/overview",
        models: [
            { value: "claude-sonnet-4-5", label: "Claude Sonnet 4.5" },
            { value: "claude-haiku-4-5", label: "Claude Haiku 4.5" },
        ],
    },
];

const TABS: Array<{ id: SettingsTab; zh: string; en: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "profile", zh: "個人偏好", en: "Preferences", icon: Settings2 },
    { id: "ai", zh: "AI 增強", en: "AI Boost", icon: Brain },
    { id: "notify", zh: "提醒通知", en: "Alerts", icon: Bell },
];

function mergePreferences(input?: Partial<Preferences>): Preferences {
    return {
        ...DEFAULT_PREFERENCES,
        ...(input || {}),
        notifications: {
            ...DEFAULT_PREFERENCES.notifications,
            ...(input?.notifications || {}),
        },
    };
}

function StatusPill({ ok, children }: { ok: boolean; children: React.ReactNode }) {
    return (
        <span className={cn(
            "inline-flex rounded-full border px-2.5 py-1 text-xs",
            ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-border bg-muted text-muted-foreground"
        )}>
            {children}
        </span>
    );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
    return <span className="text-sm font-medium text-foreground">{children}</span>;
}

export default function SettingsPage() {
    const { locale, setLocale } = useI18n();
    const isEnglish = locale === "en";
    const toast = useToast();
    const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [isTesting, setIsTesting] = useState(false);
    const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
    const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
    const [config, setConfig] = useState<SystemConfig>({});
    const [watchlistItems, setWatchlistItems] = useState<WatchlistItem[]>([]);
    const [lineBinding, setLineBinding] = useState<{ code: string; bindText: string; deepLinkUrl: string; expiresAt: string } | null>(null);
    const [aiForm, setAiForm] = useState({
        provider: "gemini" as AiProviderId,
        model: "gemini-2.5-flash",
        apiKey: "",
    });

    const aiProviders = useMemo(() => (
        config.aiApi?.providers?.length ? config.aiApi.providers : FALLBACK_AI_PROVIDERS
    ), [config.aiApi?.providers]);

    const selectedProvider = useMemo(() => (
        aiProviders.find((item) => item.id === aiForm.provider) || aiProviders[0] || FALLBACK_AI_PROVIDERS[0]
    ), [aiForm.provider, aiProviders]);

    useEffect(() => {
        void loadSettings();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        try {
            const stored = window.sessionStorage.getItem("lineBinding");
            if (stored) setLineBinding(JSON.parse(stored));
        } catch {
            setLineBinding(null);
        }
    }, []);

    async function loadSettings() {
        setIsLoading(true);
        try {
            const [me, prefs, systemConfig] = await Promise.all([
                apiGet<{ authenticated?: boolean; user?: AuthUser }>("/api/auth/me"),
                apiGet<{ preferences?: Preferences }>("/api/user/preferences"),
                apiGet<SystemConfig>("/api/system/config"),
            ]);
            let watchlist: WatchlistItem[] = [];
            try {
                const watchlistData = await apiGet<{ groups?: WatchlistGroup[] }>("/api/stocks/watchlist");
                watchlist = (watchlistData.groups || []).flatMap((group) => group.items || []);
            } catch {
                watchlist = [];
            }
            const nextPrefs = mergePreferences(prefs.preferences);
            const providers = systemConfig.aiApi?.providers?.length ? systemConfig.aiApi.providers : FALLBACK_AI_PROVIDERS;
            const provider = systemConfig.aiApi?.configured?.provider || systemConfig.aiApiProvider || "gemini";
            const selected = providers.find((item) => item.id === provider) || providers[0] || FALLBACK_AI_PROVIDERS[0];

            setCurrentUser(me.user || null);
            setPreferences(nextPrefs);
            setConfig(systemConfig);
            setWatchlistItems(watchlist);
            setAiForm({
                provider,
                model: systemConfig.aiApi?.configured?.model || systemConfig.aiApiModel || selected.defaultModel,
                apiKey: "",
            });
        } finally {
            setIsLoading(false);
        }
    }

    async function savePreferences() {
        setIsSaving(true);
        try {
            const data = await apiPutWrite<{ preferences?: Preferences }>("/api/user/preferences", preferences);
            const saved = mergePreferences(data.preferences);
            setPreferences(saved);
            setLocale(saved.language);
            toast.success(isEnglish ? "Preferences saved" : "偏好已儲存");
        } catch (error) {
            toast.error(isEnglish ? "Failed to save preferences" : "偏好儲存失敗", error instanceof Error ? error.message : undefined);
        } finally {
            setIsSaving(false);
        }
    }

    async function saveAlertPreferences() {
        setIsSaving(true);
        try {
            const data = await apiPutWrite<{ preferences?: Preferences }>("/api/user/preferences", preferences);
            const saved = mergePreferences(data.preferences);
            setPreferences(saved);

            if (saved.notifications.discordUserId && saved.notifications.discordDigestSymbols.length > 0) {
                await apiPostWrite("/api/user/discord-digest/preview", {});
                toast.success(isEnglish ? "Alert preferences saved and Discord preview sent" : "提醒設定已儲存，並已發送 Discord 預覽");
            } else {
                toast.success(isEnglish ? "Alert preferences saved" : "提醒設定已儲存");
            }
        } catch (error) {
            toast.error(isEnglish ? "Failed to save alert preferences" : "提醒設定儲存失敗", error instanceof Error ? error.message : undefined);
        } finally {
            setIsSaving(false);
        }
    }

    async function saveAlertPreferencesV2() {
        setIsSaving(true);
        try {
            const data = await apiPutWrite<{ preferences?: Preferences }>("/api/user/preferences", preferences);
            const saved = mergePreferences(data.preferences);
            setPreferences(saved);

            let previewCount = 0;
            if (saved.notifications.discordUserId && saved.notifications.discordDigestSymbols.length > 0) {
                await apiPostWrite("/api/user/discord-digest/preview", {});
                previewCount += 1;
            }
            if (saved.notifications.lineUserId && saved.notifications.lineDigestSymbols.length > 0) {
                await apiPostWrite("/api/user/line-digest/preview", {});
                previewCount += 1;
            }
            toast.success(previewCount > 0
                ? (isEnglish ? "Alert preferences saved and preview sent" : "提醒設定已儲存，並已發送預覽")
                : (isEnglish ? "Alert preferences saved" : "提醒設定已儲存"));
        } catch (error) {
            toast.error(isEnglish ? "Failed to save alert preferences" : "提醒設定儲存失敗", error instanceof Error ? error.message : undefined);
        } finally {
            setIsSaving(false);
        }
    }

    async function startLineBinding() {
        try {
            const data = await apiPostWrite<{ code: string; bindText: string; deepLinkUrl: string; expiresAt: string }>("/api/user/line-binding", {});
            setLineBinding(data);
            window.sessionStorage.setItem("lineBinding", JSON.stringify(data));
            window.open(data.deepLinkUrl, "_blank", "noopener,noreferrer");
        } catch (error) {
            toast.error(isEnglish ? "Failed to create LINE binding link" : "LINE 綁定連結建立失敗", error instanceof Error ? error.message : undefined);
        }
    }

    async function copyLineBindingText() {
        if (!lineBinding?.bindText) return;
        try {
            await navigator.clipboard.writeText(lineBinding.bindText);
            toast.success(isEnglish ? "Binding text copied" : "綁定文字已複製");
        } catch (error) {
            toast.error(isEnglish ? "Failed to copy binding text" : "綁定文字複製失敗", error instanceof Error ? error.message : undefined);
        }
    }

    function toggleDiscordDigestSymbol(symbolRaw?: string) {
        const symbol = String(symbolRaw || "").trim();
        if (!symbol) return;
        setPreferences((prev) => {
            const current = prev.notifications.discordDigestSymbols || [];
            const exists = current.includes(symbol);
            const nextSymbols = exists
                ? current.filter((item) => item !== symbol)
                : current.length >= 5
                    ? current
                    : [...current, symbol];
            return {
                ...prev,
                notifications: {
                    ...prev.notifications,
                    discordDigestSymbols: nextSymbols,
                    discordDailyDigest: nextSymbols.length > 0 ? prev.notifications.discordDailyDigest : false,
                },
            };
        });
    }

    function toggleLineDigestSymbol(symbolRaw?: string) {
        const symbol = String(symbolRaw || "").trim();
        if (!symbol) return;
        setPreferences((prev) => {
            const current = prev.notifications.lineDigestSymbols || [];
            const exists = current.includes(symbol);
            const nextSymbols = exists
                ? current.filter((item) => item !== symbol)
                : current.length >= 5
                    ? current
                    : [...current, symbol];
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

    function buildAiPayload() {
        return {
            aiApiProvider: aiForm.provider,
            aiApiModel: aiForm.model,
            ...(aiForm.provider === "gemini" ? { geminiApiKeys: aiForm.apiKey || undefined, geminiApiModel: aiForm.model } : {}),
            ...(aiForm.provider === "openai" ? { openaiApiKey: aiForm.apiKey || undefined, openaiApiModel: aiForm.model } : {}),
            ...(aiForm.provider === "deepseek" ? { deepseekApiKey: aiForm.apiKey || undefined, deepseekApiModel: aiForm.model } : {}),
            ...(aiForm.provider === "claude" ? { anthropicApiKey: aiForm.apiKey || undefined, anthropicModel: aiForm.model } : {}),
            simpleSetup: {
                ai: {
                    backend: "ai-api",
                    apiProvider: aiForm.provider,
                    apiModel: aiForm.model,
                },
            },
        };
    }

    async function testAiApi() {
        setIsTesting(true);
        try {
            await apiPostWrite("/api/system/backend/test", {
                backend: "ai-api",
                provider: aiForm.provider,
                apiKey: aiForm.apiKey,
                model: aiForm.model,
            });
            toast.success(isEnglish ? "AI API test passed" : "AI API 測試成功");
        } catch (error) {
            toast.error(isEnglish ? "AI API test failed" : "AI API 測試失敗", error instanceof Error ? error.message : undefined);
        } finally {
            setIsTesting(false);
        }
    }

    async function saveAiSettings() {
        setIsSaving(true);
        try {
            await apiPostWrite("/api/system/config", buildAiPayload());
            toast.success(isEnglish ? "AI API saved" : "AI API 已儲存");
            await loadSettings();
        } catch (error) {
            toast.error(isEnglish ? "Failed to save AI API" : "AI API 儲存失敗", error instanceof Error ? error.message : undefined);
        } finally {
            setIsSaving(false);
        }
    }

    if (isLoading) {
        return (
            <div className="flex min-h-screen items-center justify-center">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
            </div>
        );
    }

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 p-4 md:p-6">
            <header className="flex flex-col gap-2 border-b border-border/60 pb-5 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <p className="text-sm font-medium text-primary">Stock Helper</p>
                    <h1 className="mt-1 text-2xl font-semibold">{isEnglish ? "Settings" : "設定"}</h1>
                </div>
                {currentUser?.isAdmin && (
                    <DashboardNavLink href="/dashboard/admin" className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm hover:bg-secondary no-underline">
                        <ShieldCheck className="h-4 w-4" />
                        {isEnglish ? "Admin settings" : "管理員設定"}
                    </DashboardNavLink>
                )}
            </header>

            <div className="flex flex-wrap gap-2 rounded-lg border border-border bg-card p-2">
                {TABS.map((tab) => {
                    const Icon = tab.icon;
                    const label = isEnglish ? tab.en : tab.zh;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveTab(tab.id)}
                            className={cn(
                                "inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm",
                                activeTab === tab.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary"
                            )}
                        >
                            <Icon className="h-4 w-4" />
                            {label}
                        </button>
                    );
                })}
            </div>

            {activeTab === "profile" && (
                <section className="space-y-5 rounded-lg border border-border bg-card p-4">
                    <div>
                        <h2 className="text-lg font-semibold">{isEnglish ? "Personal Preferences" : "個人偏好"}</h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {isEnglish ? "These settings change how Stock Helper explains and prioritizes information for you." : "這些設定只影響你的使用體驗，不會更動網站部署。"}
                        </p>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                        <label className="block">
                            <FieldLabel>{isEnglish ? "Language" : "語言"}</FieldLabel>
                            <select
                                value={preferences.language}
                                onChange={(event) => setPreferences((prev) => ({ ...prev, language: event.target.value as Locale }))}
                                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none"
                            >
                                <option value="zh-TW">繁體中文</option>
                                <option value="en">English</option>
                            </select>
                        </label>

                        <label className="block">
                            <FieldLabel>{isEnglish ? "Market Focus" : "偏好市場"}</FieldLabel>
                            <select
                                value={preferences.marketFocus}
                                onChange={(event) => setPreferences((prev) => ({ ...prev, marketFocus: event.target.value as Preferences["marketFocus"] }))}
                                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none"
                            >
                                <option value="both">{isEnglish ? "Taiwan + US" : "台股 + 美股"}</option>
                                <option value="tw">{isEnglish ? "Taiwan stocks" : "台股"}</option>
                                <option value="us">{isEnglish ? "US stocks" : "美股"}</option>
                            </select>
                        </label>

                        <label className="block">
                            <FieldLabel>{isEnglish ? "AI Answer Style" : "AI 回答方式"}</FieldLabel>
                            <select
                                value={preferences.aiStyle}
                                onChange={(event) => setPreferences((prev) => ({ ...prev, aiStyle: event.target.value as Preferences["aiStyle"] }))}
                                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none"
                            >
                                <option value="beginner">{isEnglish ? "Beginner friendly" : "新手解釋"}</option>
                                <option value="summary">{isEnglish ? "Short summary" : "重點摘要"}</option>
                                <option value="technical">{isEnglish ? "Technical analysis" : "技術分析"}</option>
                            </select>
                        </label>

                        <label className="block">
                            <FieldLabel>{isEnglish ? "Memory Depth" : "記憶深度"}</FieldLabel>
                            <select
                                value={preferences.memoryDepth}
                                onChange={(event) => setPreferences((prev) => ({ ...prev, memoryDepth: event.target.value as Preferences["memoryDepth"] }))}
                                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none"
                            >
                                <option value="short">{isEnglish ? "Short" : "短"}</option>
                                <option value="medium">{isEnglish ? "Medium (recommended)" : "中（推薦）"}</option>
                                <option value="long">{isEnglish ? "Long" : "長"}</option>
                            </select>
                        </label>

                        <label className="block md:col-span-2">
                            <FieldLabel>{isEnglish ? "Default Home Stock" : "首頁預設股票"}</FieldLabel>
                            <input
                                value={preferences.homeSymbol}
                                onChange={(event) => setPreferences((prev) => ({ ...prev, homeSymbol: event.target.value }))}
                                placeholder={isEnglish ? "Optional, e.g. 2330.TW or NVDA" : "可不填，例如 2330.TW 或 NVDA"}
                                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-cyan-400"
                            />
                        </label>
                    </div>

                    <label className="flex items-center gap-2 text-sm">
                        <input
                            type="checkbox"
                            checked={preferences.rememberPreferences}
                            onChange={(event) => setPreferences((prev) => ({ ...prev, rememberPreferences: event.target.checked }))}
                        />
                        {isEnglish ? "Allow AI to remember my stock preferences" : "允許 AI 記住我的股票偏好"}
                    </label>

                    <button type="button" disabled={isSaving} onClick={() => void savePreferences()} className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">
                        <Save className="h-4 w-4" />
                        {isEnglish ? "Save preferences" : "儲存偏好"}
                    </button>
                </section>
            )}

            {activeTab === "ai" && (
                <section className="space-y-5 rounded-lg border border-border bg-card p-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                            <h2 className="text-lg font-semibold">{isEnglish ? "AI Boost" : "AI 增強"}</h2>
                            <p className="mt-1 text-sm text-muted-foreground">
                                {isEnglish
                                    ? "You can leave this blank. The site default Gemini key will be used first, and the server local model is only a fallback."
                                    : "可以不填。網站會先用預設 Gemini；如果你填自己的 API，會優先使用你的。伺服器本地模型只做備援。"}
                            </p>
                        </div>
                        <StatusPill ok={!!config.aiApi?.configured?.apiKeyConfigured}>
                            {config.aiApi?.configured?.apiKeyConfigured
                                ? (isEnglish ? "Personal API active" : "個人 API 已啟用")
                                : (isEnglish ? "Using site default" : "使用網站預設")}
                        </StatusPill>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                        <label className="block">
                            <FieldLabel>{isEnglish ? "API Provider" : "API 供應商"}</FieldLabel>
                            <select
                                value={aiForm.provider}
                                onChange={(event) => {
                                    const provider = event.target.value as AiProviderId;
                                    const next = aiProviders.find((item) => item.id === provider) || FALLBACK_AI_PROVIDERS[0];
                                    setAiForm({ provider, model: next.defaultModel, apiKey: "" });
                                }}
                                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none"
                            >
                                {aiProviders.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                            </select>
                        </label>

                        <label className="block">
                            <FieldLabel>{isEnglish ? "Model" : "模型"}</FieldLabel>
                            <select
                                value={aiForm.model}
                                onChange={(event) => setAiForm((prev) => ({ ...prev, model: event.target.value }))}
                                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none"
                            >
                                {selectedProvider.models.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                            </select>
                        </label>

                        <label className="block md:col-span-2">
                            <FieldLabel>{selectedProvider.label} API Key</FieldLabel>
                            <input
                                type="password"
                                value={aiForm.apiKey}
                                onChange={(event) => setAiForm((prev) => ({ ...prev, apiKey: event.target.value }))}
                                placeholder={isEnglish ? "Leave blank to keep using the site default" : "不填就繼續使用網站預設"}
                                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-cyan-400"
                            />
                            {config.aiApi?.configured?.apiKeyMasked && (
                                <p className="mt-2 text-xs text-muted-foreground">
                                    {isEnglish ? "Current saved key" : "目前已儲存"}：{config.aiApi.configured.apiKeyMasked}
                                </p>
                            )}
                        </label>
                    </div>

                    <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => void testAiApi()} className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm hover:bg-secondary">
                            <Bot className={cn("h-4 w-4", isTesting && "animate-pulse")} />
                            {isEnglish ? "Test my API" : "測試我的 API"}
                        </button>
                        <button type="button" disabled={isSaving} onClick={() => void saveAiSettings()} className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">
                            <Save className="h-4 w-4" />
                            {isEnglish ? "Save AI API" : "儲存 AI API"}
                        </button>
                        <a href={selectedProvider.docs} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm hover:bg-secondary">
                            <ExternalLink className="h-4 w-4" />
                            {isEnglish ? "Provider docs" : "官方文件"}
                        </a>
                    </div>
                </section>
            )}

            {activeTab === "notify" && (
                <section className="space-y-5 rounded-lg border border-border bg-card p-4">
                    <div>
                        <h2 className="text-lg font-semibold">{isEnglish ? "Alerts" : "提醒通知"}</h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {isEnglish
                                ? "You only need to connect the bot. Technical setup is managed by the site owner."
                                : "你只需要加入或邀請 Bot。技術設定由站長處理。"}
                        </p>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                        <div className="rounded-lg border border-border/70 bg-background/45 p-4">
                            <div className="flex items-center justify-between gap-3">
                                <div className="font-semibold">LINE Bot</div>
                                <StatusPill ok={!!config.simpleSetup?.messaging?.lineConfigured}>{config.simpleSetup?.messaging?.lineConfigured ? (isEnglish ? "Available" : "可使用") : (isEnglish ? "Not ready" : "尚未啟用")}</StatusPill>
                            </div>
                            <p className="mt-2 text-sm text-muted-foreground">{isEnglish ? "Add the official account, then bind your Stock Helper account." : "加入官方帳號後，再綁定你的 Stock Helper 帳號。"}</p>
                            {config.lineAddFriendUrl ? (
                                <a href={config.lineAddFriendUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground">
                                    <ExternalLink className="h-4 w-4" />
                                    {isEnglish ? "Add LINE friend" : "加入 LINE 好友"}
                                </a>
                            ) : (
                                <p className="mt-3 rounded-md border border-dashed border-border px-3 py-2 text-sm text-muted-foreground">{isEnglish ? "The owner has not set the LINE link yet." : "站長尚未設定 LINE 加好友連結。"}</p>
                            )}
                            <div className="mt-4 border-t border-border/70 pt-4">
                                <div className="flex items-center justify-between gap-3">
                                    <FieldLabel>{isEnglish ? "LINE binding" : "LINE 綁定"}</FieldLabel>
                                    <span className={cn("rounded-full px-2 py-1 text-xs", preferences.notifications.lineUserId ? "bg-emerald-500/15 text-emerald-300" : "bg-secondary text-muted-foreground")}>
                                        {preferences.notifications.lineUserId ? (isEnglish ? "Linked" : "已綁定") : (isEnglish ? "Not linked" : "未綁定")}
                                    </span>
                                </div>
                                <button type="button" onClick={() => void startLineBinding()} className="mt-3 inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground">
                                    <ExternalLink className="h-4 w-4" />
                                    {isEnglish ? "Bind with LINE" : "一鍵綁定 LINE"}
                                </button>
                                {lineBinding && (
                                    <div className="mt-3 rounded-md border border-dashed border-border px-3 py-2 text-sm text-muted-foreground">
                                        <div>{isEnglish ? "If LINE did not open, send this message:" : "如果 LINE 沒有自動開啟，請傳送："}</div>
                                        <div className="mt-2 flex items-center gap-2">
                                            <code className="min-w-0 flex-1 rounded bg-background px-2 py-1 text-xs text-foreground">{lineBinding.bindText}</code>
                                            <button type="button" onClick={() => void copyLineBindingText()} className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border hover:bg-secondary" title={isEnglish ? "Copy" : "複製"}>
                                                <Copy className="h-4 w-4" />
                                            </button>
                                        </div>
                                    </div>
                                )}
                                <div className="mt-4">
                                    <div className="flex items-center justify-between gap-3">
                                        <FieldLabel>{isEnglish ? "Daily LINE stocks" : "每日 LINE 推播股票"}</FieldLabel>
                                        <span className="text-xs text-muted-foreground">{preferences.notifications.lineDigestSymbols.length}/5</span>
                                    </div>
                                    <div className="mt-2 max-h-56 space-y-2 overflow-y-auto rounded-md border border-border/70 bg-background/35 p-2">
                                        {watchlistItems.map((item) => {
                                            const symbol = item.yahooSymbol || item.symbol || "";
                                            const selected = preferences.notifications.lineDigestSymbols.includes(symbol);
                                            const disabled = !selected && preferences.notifications.lineDigestSymbols.length >= 5;
                                            return (
                                                <label key={`line-${symbol}-${item.id || item.name}`} className={cn("flex items-center justify-between gap-3 rounded-md px-2 py-2 text-sm", disabled ? "opacity-45" : "hover:bg-secondary")}>
                                                    <span className="min-w-0">
                                                        <span className="font-medium">{item.name || symbol}</span>
                                                        <span className="ml-2 text-xs text-muted-foreground">{symbol}</span>
                                                    </span>
                                                    <input type="checkbox" checked={selected} disabled={disabled} onChange={() => toggleLineDigestSymbol(symbol)} />
                                                </label>
                                            );
                                        })}
                                        {watchlistItems.length === 0 && (
                                            <p className="px-2 py-4 text-center text-sm text-muted-foreground">
                                                {isEnglish ? "Add stocks to your watchlist first." : "請先到關注清單加入股票。"}
                                            </p>
                                        )}
                                    </div>
                                    <label className="mt-3 flex items-center gap-2 text-sm">
                                        <input
                                            type="checkbox"
                                            checked={preferences.notifications.lineDailyDigest}
                                            disabled={!preferences.notifications.lineDigestSymbols.length}
                                            onChange={(event) => setPreferences((prev) => ({
                                                ...prev,
                                                notifications: { ...prev.notifications, lineDailyDigest: event.target.checked },
                                            }))}
                                        />
                                        {isEnglish ? "Send daily digest at 12:00 Taipei time" : "每天中午 12:00 主動推播"}
                                    </label>
                                </div>
                            </div>
                        </div>

                        <div className="rounded-lg border border-border/70 bg-background/45 p-4">
                            <div className="flex items-center justify-between gap-3">
                                <div className="font-semibold">Discord Bot</div>
                                <StatusPill ok={!!config.simpleSetup?.messaging?.discordConfigured}>{config.simpleSetup?.messaging?.discordConfigured ? (isEnglish ? "Available" : "可使用") : (isEnglish ? "Not ready" : "尚未啟用")}</StatusPill>
                            </div>
                            <p className="mt-2 text-sm text-muted-foreground">{isEnglish ? "Invite the bot to your server, then choose which alerts you want." : "邀請 Bot 到你的伺服器，再選擇要接收哪些提醒。"}</p>
                            {config.discordInviteUrl ? (
                                <a href={config.discordInviteUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground">
                                    <ExternalLink className="h-4 w-4" />
                                    {isEnglish ? "Invite Discord bot" : "邀請 Discord Bot"}
                                </a>
                            ) : (
                                <p className="mt-3 rounded-md border border-dashed border-border px-3 py-2 text-sm text-muted-foreground">{isEnglish ? "The owner has not set the Discord invite link yet." : "站長尚未設定 Discord 邀請連結。"}</p>
                            )}
                            <div className="mt-4 border-t border-border/70 pt-4">
                                <label className="block">
                                    <FieldLabel>{isEnglish ? "Discord user ID" : "Discord 使用者 ID"}</FieldLabel>
                                    <input
                                        value={preferences.notifications.discordUserId}
                                        onChange={(event) => setPreferences((prev) => ({
                                            ...prev,
                                            notifications: { ...prev.notifications, discordUserId: event.target.value },
                                        }))}
                                        placeholder="959012636329128016"
                                        className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-cyan-400"
                                    />
                                </label>
                                <div className="mt-4">
                                    <div className="flex items-center justify-between gap-3">
                                        <FieldLabel>{isEnglish ? "Daily Discord stocks" : "每日推播股票"}</FieldLabel>
                                        <span className="text-xs text-muted-foreground">{preferences.notifications.discordDigestSymbols.length}/5</span>
                                    </div>
                                    <div className="mt-2 max-h-56 space-y-2 overflow-y-auto rounded-md border border-border/70 bg-background/35 p-2">
                                        {watchlistItems.map((item) => {
                                            const symbol = item.yahooSymbol || item.symbol || "";
                                            const selected = preferences.notifications.discordDigestSymbols.includes(symbol);
                                            const disabled = !selected && preferences.notifications.discordDigestSymbols.length >= 5;
                                            return (
                                                <label key={`${symbol}-${item.id || item.name}`} className={cn("flex items-center justify-between gap-3 rounded-md px-2 py-2 text-sm", disabled ? "opacity-45" : "hover:bg-secondary")}>
                                                    <span className="min-w-0">
                                                        <span className="font-medium">{item.name || symbol}</span>
                                                        <span className="ml-2 text-xs text-muted-foreground">{symbol}</span>
                                                    </span>
                                                    <input
                                                        type="checkbox"
                                                        checked={selected}
                                                        disabled={disabled}
                                                        onChange={() => toggleDiscordDigestSymbol(symbol)}
                                                    />
                                                </label>
                                            );
                                        })}
                                        {watchlistItems.length === 0 && (
                                            <p className="px-2 py-4 text-center text-sm text-muted-foreground">
                                                {isEnglish ? "Add stocks to your watchlist first." : "請先到關注清單加入股票。"}
                                            </p>
                                        )}
                                    </div>
                                    <label className="mt-3 flex items-center gap-2 text-sm">
                                        <input
                                            type="checkbox"
                                            checked={preferences.notifications.discordDailyDigest}
                                            disabled={!preferences.notifications.discordDigestSymbols.length}
                                            onChange={(event) => setPreferences((prev) => ({
                                                ...prev,
                                                notifications: { ...prev.notifications, discordDailyDigest: event.target.checked },
                                            }))}
                                        />
                                        {isEnglish ? "Send daily digest at 12:00 Taipei time" : "每天中午 12:00 主動推播"}
                                    </label>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                        <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={preferences.notifications.priceAlerts} onChange={(event) => setPreferences((prev) => ({ ...prev, notifications: { ...prev.notifications, priceAlerts: event.target.checked } }))} />
                            {isEnglish ? "Price alerts" : "價格提醒"}
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={preferences.notifications.newsSummary} onChange={(event) => setPreferences((prev) => ({ ...prev, notifications: { ...prev.notifications, newsSummary: event.target.checked } }))} />
                            {isEnglish ? "News summaries" : "新聞摘要"}
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={preferences.notifications.dailyDigest} onChange={(event) => setPreferences((prev) => ({ ...prev, notifications: { ...prev.notifications, dailyDigest: event.target.checked } }))} />
                            {isEnglish ? "Daily digest" : "每日摘要"}
                        </label>
                        <label className="block">
                            <FieldLabel>{isEnglish ? "Frequency" : "通知頻率"}</FieldLabel>
                            <select
                                value={preferences.notifications.frequency}
                                onChange={(event) => setPreferences((prev) => ({ ...prev, notifications: { ...prev.notifications, frequency: event.target.value as Preferences["notifications"]["frequency"] } }))}
                                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none"
                            >
                                <option value="important">{isEnglish ? "Important only" : "重要事件"}</option>
                                <option value="instant">{isEnglish ? "Instant" : "即時"}</option>
                                <option value="daily">{isEnglish ? "Daily" : "每日"}</option>
                                <option value="off">{isEnglish ? "Off" : "關閉"}</option>
                            </select>
                        </label>
                    </div>

                    <button type="button" disabled={isSaving} onClick={() => void saveAlertPreferencesV2()} className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">
                        <Save className="h-4 w-4" />
                        {isEnglish ? "Save alert preferences" : "儲存提醒偏好"}
                    </button>
                </section>
            )}
        </div>
    );
}
