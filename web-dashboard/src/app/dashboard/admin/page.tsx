"use client";

import React, { useEffect, useState } from "react";
import { Database, ExternalLink, RefreshCw, Save, Shield, Trash2 } from "lucide-react";
import { apiDeleteWrite, apiGet, apiPostWrite, apiPutWrite } from "@/lib/api-client";
import { useToast } from "@/components/ui/toast-provider";
import { useI18n } from "@/components/I18nProvider";
import { cn } from "@/lib/utils";

type ProviderId = "alphavantage" | "finnhub" | "twelvedata";

type AuthUser = {
    username: string;
    isAdmin?: boolean;
};

type StockProvider = {
    id: number;
    provider: ProviderId;
    label: string;
    enabled: boolean;
    testSymbol: string;
    apiKeyMasked: string;
};

type SystemConfig = {
    publicBaseUrl?: string;
    lineConfigured?: boolean;
    lineWebhookUrl?: string;
    lineAddFriendUrl?: string;
    discordInviteUrl?: string;
    aiRouting?: {
        siteGemini?: {
            count?: number;
            keys?: Array<{
                index: number;
                keyMasked: string;
                status: string;
                cooldownRemainingMs: number;
                failures: number;
                successes: number;
                lastError?: string;
            }>;
        };
        localFallback?: {
            enabled?: boolean;
            model?: string;
            maxConcurrency?: number;
            active?: number;
            pending?: number;
        };
    };
    simpleSetup?: {
        messaging?: { discordConfigured?: boolean; lineConfigured?: boolean };
    };
};

const STOCK_PROVIDER_OPTIONS: Array<{ value: ProviderId; label: string; docs: string }> = [
    { value: "alphavantage", label: "Alpha Vantage", docs: "https://www.alphavantage.co/documentation/" },
    { value: "finnhub", label: "Finnhub", docs: "https://finnhub.io/docs/api" },
    { value: "twelvedata", label: "Twelve Data", docs: "https://twelvedata.com/docs" },
];

function Status({ ok, label }: { ok: boolean; label: string }) {
    return (
        <span className={cn(
            "rounded-full border px-2.5 py-1 text-xs",
            ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-border bg-muted text-muted-foreground"
        )}>
            {label}
        </span>
    );
}

function TextInput({
    label,
    value,
    onChange,
    placeholder,
    type = "text",
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    type?: string;
}) {
    return (
        <label className="block">
            <span className="text-sm font-medium">{label}</span>
            <input
                type={type}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                placeholder={placeholder}
                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-cyan-400"
            />
        </label>
    );
}

export default function AdminPage() {
    const { locale } = useI18n();
    const isEnglish = locale === "en";
    const toast = useToast();
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [isTesting, setIsTesting] = useState<string | null>(null);
    const [user, setUser] = useState<AuthUser | null>(null);
    const [config, setConfig] = useState<SystemConfig>({});
    const [stockProviders, setStockProviders] = useState<StockProvider[]>([]);
    const [stockForm, setStockForm] = useState({
        provider: "alphavantage" as ProviderId,
        apiKey: "",
        testSymbol: "NVDA",
        enabled: false,
    });
    const [linkForm, setLinkForm] = useState({
        publicBaseUrl: "",
        lineAddFriendUrl: "",
        discordInviteUrl: "",
    });

    useEffect(() => {
        void loadAdminData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    async function loadAdminData() {
        setIsLoading(true);
        try {
            const [me, systemConfig, providers] = await Promise.all([
                apiGet<{ user?: AuthUser }>("/api/auth/me"),
                apiGet<SystemConfig>("/api/system/config"),
                apiGet<{ providers?: StockProvider[] }>("/api/stocks/providers"),
            ]);
            setUser(me.user || null);
            setConfig(systemConfig);
            setStockProviders(Array.isArray(providers.providers) ? providers.providers : []);
            setLinkForm({
                publicBaseUrl: systemConfig.publicBaseUrl || "",
                lineAddFriendUrl: systemConfig.lineAddFriendUrl || "",
                discordInviteUrl: systemConfig.discordInviteUrl || "",
            });
        } finally {
            setIsLoading(false);
        }
    }

    async function saveLinks() {
        setIsSaving(true);
        try {
            await apiPostWrite("/api/system/config", linkForm);
            toast.success(isEnglish ? "Public links saved" : "公開連結已儲存");
            await loadAdminData();
        } catch (error) {
            toast.error(isEnglish ? "Failed to save links" : "公開連結儲存失敗", error instanceof Error ? error.message : undefined);
        } finally {
            setIsSaving(false);
        }
    }

    async function saveStockProvider() {
        setIsSaving(true);
        try {
            await apiPostWrite("/api/stocks/providers", {
                provider: stockForm.provider,
                apiKey: stockForm.apiKey || undefined,
                testSymbol: stockForm.testSymbol,
                enabled: stockForm.enabled,
            });
            toast.success(isEnglish ? "Stock API provider saved" : "股票 API 供應商已儲存");
            setStockForm((prev) => ({ ...prev, apiKey: "", enabled: false }));
            await loadAdminData();
        } catch (error) {
            toast.error(isEnglish ? "Failed to save stock provider" : "股票 API 儲存失敗", error instanceof Error ? error.message : undefined);
        } finally {
            setIsSaving(false);
        }
    }

    async function testStockProvider(provider?: StockProvider) {
        const target = provider
            ? { id: provider.id, provider: provider.provider, testSymbol: provider.testSymbol || "NVDA" }
            : stockForm;
        const targetKey = provider ? String(provider.id) : target.provider;
        setIsTesting(`provider-${targetKey}`);
        try {
            await apiPostWrite("/api/stocks/providers/test", target);
            toast.success(isEnglish ? "Stock API test passed" : "股票 API 測試成功");
            await loadAdminData();
        } catch (error) {
            toast.error(isEnglish ? "Stock API test failed" : "股票 API 測試失敗", error instanceof Error ? error.message : undefined);
        } finally {
            setIsTesting(null);
        }
    }

    async function toggleProvider(provider: StockProvider) {
        setIsSaving(true);
        try {
            await apiPutWrite(`/api/stocks/providers/${provider.id}`, {
                provider: provider.provider,
                testSymbol: provider.testSymbol,
                enabled: !provider.enabled,
            });
            await loadAdminData();
        } finally {
            setIsSaving(false);
        }
    }

    async function deleteProvider(provider: StockProvider) {
        setIsSaving(true);
        try {
            await apiDeleteWrite(`/api/stocks/providers/${provider.id}`);
            toast.success(isEnglish ? "Stock provider deleted" : "股票供應商已刪除");
            await loadAdminData();
        } catch (error) {
            toast.error(isEnglish ? "Failed to delete provider" : "刪除失敗", error instanceof Error ? error.message : undefined);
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

    if (!user?.isAdmin) {
        return (
            <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-4 p-6">
                <div className="rounded-lg border border-border bg-card p-6">
                    <Shield className="h-8 w-8 text-muted-foreground" />
                    <h1 className="mt-4 text-xl font-semibold">{isEnglish ? "Admin only" : "僅限管理員"}</h1>
                    <p className="mt-2 text-sm text-muted-foreground">
                        {isEnglish ? "Deployment settings are hidden from general users." : "部署型設定不開放給一般使用者。"}
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 p-4 md:p-6">
            <header className="border-b border-border/60 pb-5">
                <p className="text-sm font-medium text-primary">Stock Helper</p>
                <h1 className="mt-1 text-2xl font-semibold">{isEnglish ? "Admin Settings" : "管理員設定"}</h1>
            </header>

            <section className="space-y-4 rounded-lg border border-border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-lg font-semibold">{isEnglish ? "AI Runtime" : "AI 運行狀態"}</h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {isEnglish
                                ? "Shows the site Gemini key pool and the local Ollama fallback queue."
                                : "顯示站台 Gemini Key Pool 與本地 Ollama 備援佇列。"}
                        </p>
                    </div>
                    <Status
                        ok={(config.aiRouting?.siteGemini?.count || 0) >= 1}
                        label={`${isEnglish ? "Gemini keys" : "Gemini Key"}：${config.aiRouting?.siteGemini?.count || 0}`}
                    />
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-md border border-border/70 bg-background/45 p-3">
                        <div className="text-sm font-medium">{isEnglish ? "Site Gemini Pool" : "站台 Gemini 分流池"}</div>
                        <div className="mt-3 space-y-2">
                            {(config.aiRouting?.siteGemini?.keys || []).map((item) => (
                                <div key={item.index} className="flex items-center justify-between gap-3 rounded-md border border-border/60 px-3 py-2 text-xs">
                                    <span>#{item.index} {item.keyMasked}</span>
                                    <span className={cn(
                                        "rounded-full px-2 py-0.5",
                                        item.status === "cooldown" ? "bg-amber-500/15 text-amber-300" : "bg-emerald-500/15 text-emerald-300"
                                    )}>
                                        {item.status === "cooldown" ? (isEnglish ? "Cooling" : "冷卻中") : (isEnglish ? "Ready" : "可用")}
                                    </span>
                                </div>
                            ))}
                            {!(config.aiRouting?.siteGemini?.keys || []).length && (
                                <p className="text-sm text-muted-foreground">
                                    {isEnglish ? "No site Gemini keys configured." : "尚未設定站台 Gemini Key。"}
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="rounded-md border border-border/70 bg-background/45 p-3">
                        <div className="text-sm font-medium">{isEnglish ? "Local Fallback" : "本地模型備援"}</div>
                        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                            <dt className="text-muted-foreground">{isEnglish ? "Model" : "模型"}</dt>
                            <dd className="text-right">{config.aiRouting?.localFallback?.model || "qwen3:8b"}</dd>
                            <dt className="text-muted-foreground">{isEnglish ? "Concurrency" : "同時處理"}</dt>
                            <dd className="text-right">{config.aiRouting?.localFallback?.maxConcurrency || 1}</dd>
                            <dt className="text-muted-foreground">{isEnglish ? "Running" : "執行中"}</dt>
                            <dd className="text-right">{config.aiRouting?.localFallback?.active || 0}</dd>
                            <dt className="text-muted-foreground">{isEnglish ? "Queued" : "排隊中"}</dt>
                            <dd className="text-right">{config.aiRouting?.localFallback?.pending || 0}</dd>
                        </dl>
                    </div>
                </div>
            </section>

            <section className="space-y-4 rounded-lg border border-border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-lg font-semibold">{isEnglish ? "Public Links" : "公開連結"}</h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {isEnglish ? "These are shown to users as buttons. Bot tokens and secrets still belong in .env." : "這些連結會顯示成使用者可點的按鈕。Bot token 與 secret 仍建議放在 .env。"}
                        </p>
                    </div>
                    <Status ok={!!config.publicBaseUrl} label={config.publicBaseUrl || (isEnglish ? "No public URL" : "未設定公網網址")} />
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                    <TextInput label={isEnglish ? "Public Base URL" : "公網網址"} value={linkForm.publicBaseUrl} onChange={(value) => setLinkForm((prev) => ({ ...prev, publicBaseUrl: value }))} placeholder="https://stock.blind-glasses.org" />
                    <TextInput label={isEnglish ? "LINE add friend URL" : "LINE 加好友連結"} value={linkForm.lineAddFriendUrl} onChange={(value) => setLinkForm((prev) => ({ ...prev, lineAddFriendUrl: value }))} placeholder="https://line.me/R/ti/p/..." />
                    <TextInput label={isEnglish ? "Discord invite URL" : "Discord 邀請連結"} value={linkForm.discordInviteUrl} onChange={(value) => setLinkForm((prev) => ({ ...prev, discordInviteUrl: value }))} placeholder="https://discord.com/api/oauth2/authorize?..." />
                    <div className="rounded-md border border-border/70 bg-background/45 p-3 text-sm text-muted-foreground">
                        <div className="font-medium text-foreground">{isEnglish ? "LINE webhook" : "LINE webhook"}</div>
                        <div className="mt-1 break-all">{config.lineWebhookUrl || (isEnglish ? "Set PUBLIC_BASE_URL first." : "請先設定公網網址。")}</div>
                    </div>
                </div>

                <button type="button" disabled={isSaving} onClick={() => void saveLinks()} className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">
                    <Save className="h-4 w-4" />
                    {isEnglish ? "Save links" : "儲存連結"}
                </button>
            </section>

            <section className="space-y-4 rounded-lg border border-border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="flex items-center gap-2 text-lg font-semibold">
                            <Database className="h-5 w-5 text-primary" />
                            {isEnglish ? "Stock API Fallback" : "股票 API 備援"}
                        </h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {isEnglish ? "Yahoo remains the default. Extra providers are fallback sources when Yahoo cannot resolve data." : "Yahoo 仍是預設來源。額外 provider 只在 Yahoo 無法取得資料時補強。"}
                        </p>
                    </div>
                    <Status ok label={isEnglish ? "Yahoo built-in active" : "Yahoo 內建來源啟用中"} />
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                    <label className="block">
                        <span className="text-sm font-medium">{isEnglish ? "Provider" : "供應商"}</span>
                        <select
                            value={stockForm.provider}
                            onChange={(event) => setStockForm((prev) => ({ ...prev, provider: event.target.value as ProviderId }))}
                            className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none"
                        >
                            {STOCK_PROVIDER_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </select>
                    </label>
                    <TextInput label={isEnglish ? "Test symbol" : "測試代號"} value={stockForm.testSymbol} onChange={(value) => setStockForm((prev) => ({ ...prev, testSymbol: value }))} placeholder="NVDA" />
                    <TextInput label="API Key" type="password" value={stockForm.apiKey} onChange={(value) => setStockForm((prev) => ({ ...prev, apiKey: value }))} />
                    <label className="mt-7 flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={stockForm.enabled} onChange={(event) => setStockForm((prev) => ({ ...prev, enabled: event.target.checked }))} />
                        {isEnglish ? "Enable after saving" : "儲存後啟用"}
                    </label>
                </div>

                <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => void testStockProvider()} className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm hover:bg-secondary">
                        <RefreshCw className={cn("h-4 w-4", isTesting?.startsWith("provider-") && "animate-spin")} />
                        {isEnglish ? "Test" : "測試"}
                    </button>
                    <button type="button" disabled={isSaving} onClick={() => void saveStockProvider()} className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">
                        <Save className="h-4 w-4" />
                        {isEnglish ? "Save provider" : "儲存供應商"}
                    </button>
                    <a href={STOCK_PROVIDER_OPTIONS.find((item) => item.value === stockForm.provider)?.docs} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm hover:bg-secondary">
                        <ExternalLink className="h-4 w-4" />
                        {isEnglish ? "Provider docs" : "官方文件"}
                    </a>
                </div>

                <div className="space-y-2">
                    {stockProviders.map((provider) => (
                        <div key={provider.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border/70 bg-background/45 p-3 text-sm">
                            <div>
                                <div className="font-medium">{provider.label}</div>
                                <div className="text-xs text-muted-foreground">
                                    {isEnglish ? "Test" : "測試"}：{provider.testSymbol || "NVDA"} · Key：{provider.apiKeyMasked || (isEnglish ? "not set" : "未設定")}
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <button type="button" onClick={() => void toggleProvider(provider)} className="rounded-md border border-border px-2 py-1 text-xs hover:bg-secondary">
                                    {provider.enabled ? (isEnglish ? "Disable" : "停用") : (isEnglish ? "Enable" : "啟用")}
                                </button>
                                <button type="button" onClick={() => void testStockProvider(provider)} className="rounded-md border border-border px-2 py-1 text-xs hover:bg-secondary">
                                    {isEnglish ? "Test" : "測試"}
                                </button>
                                <button type="button" onClick={() => void deleteProvider(provider)} className="rounded-md border border-border px-2 py-1 text-xs hover:bg-secondary" aria-label={isEnglish ? "Delete provider" : "刪除供應商"}>
                                    <Trash2 className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        </div>
                    ))}
                    {stockProviders.length === 0 && (
                        <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
                            {isEnglish ? "No extra stock API providers yet." : "尚未設定額外股票 API 供應商。"}
                        </p>
                    )}
                </div>
            </section>
        </div>
    );
}
