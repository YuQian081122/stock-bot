"use client";

import React, { useState } from "react";
import { ArrowRight, Lock, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/components/I18nProvider";
import { apiPost } from "@/lib/api-client";
import { toStaticDashboardHref } from "@/lib/dashboardNavigation";

type AuthMode = "login" | "register";

export default function LoginPage() {
    const { locale } = useI18n();
    const isEnglish = locale === "en";
    const [mode, setMode] = useState<AuthMode>("login");
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);

    const copy = {
        title: mode === "login"
            ? (isEnglish ? "Sign in to Stock Helper" : "登入 Stock Helper")
            : (isEnglish ? "Create account" : "建立帳號"),
        login: isEnglish ? "Sign in" : "登入",
        register: isEnglish ? "Create account" : "建立帳號",
        idLabel: isEnglish ? "User ID" : "帳號 ID",
        idPlaceholder: isEnglish ? "Example: test" : "例如：test",
        passwordLabel: isEnglish ? "Password" : "密碼",
        passwordPlaceholder: isEnglish ? "At least 6 characters" : "至少 6 個字元",
        submit: mode === "login"
            ? (isEnglish ? "Sign in" : "登入")
            : (isEnglish ? "Create and enter" : "建立並進入"),
        failed: isEnglish ? "Authentication failed." : "登入失敗。",
    };

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        setError(null);
        setIsLoading(true);
        try {
            const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
            const data = await apiPost<{ success?: boolean; error?: string }>(endpoint, { username, password });
            if (!data.success) {
                setError(data.error || copy.failed);
                return;
            }
            window.location.replace(toStaticDashboardHref("/dashboard"));
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : copy.failed);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background p-4 text-foreground">
            <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-2xl">
                <div className="mb-6 flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-muted">
                        {mode === "login" ? <Lock className="h-5 w-5" /> : <UserPlus className="h-5 w-5" />}
                    </div>
                    <div>
                        <p className="text-xs font-medium uppercase tracking-[0.18em] text-primary">Stock Helper</p>
                        <h1 className="mt-1 text-xl font-semibold">{copy.title}</h1>
                    </div>
                </div>

                <div className="mb-5 grid grid-cols-2 rounded-xl border border-border bg-muted/40 p-1">
                    <button
                        type="button"
                        onClick={() => {
                            setMode("login");
                            setError(null);
                        }}
                        className={`rounded-lg px-3 py-2 text-sm transition ${mode === "login" ? "bg-background font-semibold shadow-sm" : "text-muted-foreground"}`}
                    >
                        {copy.login}
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setMode("register");
                            setError(null);
                        }}
                        className={`rounded-lg px-3 py-2 text-sm transition ${mode === "register" ? "bg-background font-semibold shadow-sm" : "text-muted-foreground"}`}
                    >
                        {copy.register}
                    </button>
                </div>

                <form onSubmit={submit} className="space-y-4">
                    <label className="block space-y-2">
                        <span className="text-sm text-muted-foreground">{copy.idLabel}</span>
                        <input
                            value={username}
                            onChange={(event) => setUsername(event.target.value)}
                            className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none transition focus:border-cyan-400"
                            placeholder={copy.idPlaceholder}
                            autoComplete="username"
                            autoFocus
                        />
                    </label>

                    <label className="block space-y-2">
                        <span className="text-sm text-muted-foreground">{copy.passwordLabel}</span>
                        <input
                            type="password"
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                            className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none transition focus:border-cyan-400"
                            placeholder={copy.passwordPlaceholder}
                            autoComplete={mode === "login" ? "current-password" : "new-password"}
                        />
                    </label>

                    {error && (
                        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
                            {error}
                        </div>
                    )}

                    <Button type="submit" disabled={isLoading || !username || !password} className="h-11 w-full gap-2">
                        {isLoading ? (
                            <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        ) : (
                            <ArrowRight className="h-4 w-4" />
                        )}
                        {copy.submit}
                    </Button>
                </form>
            </div>
        </div>
    );
}
