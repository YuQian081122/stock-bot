"use client";

import React, { KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Bot, Loader2, MoreVertical, Pencil, Pin, PinOff, Plus, RefreshCw, Send, Trash2, X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

const ChatMarkdown = dynamic(() => import("../components/ChatMarkdown"), { ssr: false });
import { Typewriter } from "@/components/Typewriter";
import { useGolem } from "@/components/GolemContext";
import { GolemLoading, SmoothPanel } from "@/components/GolemLoading";
import { useI18n } from "@/components/I18nProvider";
import { apiDeleteWrite, apiGet, apiPostWrite, apiPutWrite } from "@/lib/api-client";
import { socket } from "@/lib/socket";
import { cn } from "@/lib/utils";

type ChatSession = {
    id: string;
    title: string;
    pinned: boolean;
    createdAt: string;
    updatedAt: string;
    lastMessageAt?: string | null;
};

type StockRef = {
    name: string;
    symbol: string;
    yahooSymbol: string;
    market: string;
    groupName?: string;
};

type ChatMessage = {
    id: string;
    role: "user" | "assistant" | "system";
    content: string;
    stockRefs?: StockRef[];
    isThinking?: boolean;
    createdAt: string;
};

type WatchlistGroup = {
    id: number;
    name: string;
    items: Array<{
        id: number;
        name: string;
        symbol: string;
        yahooSymbol: string;
        market: string;
    }>;
};

type AgentProfile = {
    agentMode: "steady" | "research" | "trading";
    memoryDepth: "short" | "medium" | "long";
    memoryFirewallPreset: "conservative" | "balanced" | "off";
    enabledCapabilities: string[];
    statusSummary?: {
        agentModeLabel?: string;
        memoryDepthLabel?: string;
        dataProtectionLabel?: string;
        enabledCapabilityLabels?: string[];
    };
};

type AgentProfileResponse = {
    profile?: AgentProfile;
};

type SocketLogPayload = {
    type?: string;
    msg?: string;
    raw?: string;
    time?: string;
    golemId?: string;
    sessionId?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function isImeComposing(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
    const nativeEvent = event.nativeEvent as KeyboardEvent<HTMLTextAreaElement>["nativeEvent"] & {
        isComposing?: boolean;
        keyCode?: number;
    };
    return nativeEvent.isComposing === true || nativeEvent.keyCode === 229;
}

function stripSender(rawText: string): { sender: string; content: string } {
    const text = String(rawText || "").trim();
    const match = text.match(/^\[(.*?)\]\s*([\s\S]*)$/);
    if (!match) return { sender: "assistant", content: text };
    return {
        sender: match[1] || "assistant",
        content: match[2] || "",
    };
}

function cleanAssistantReply(rawText: string): string {
    const text = String(rawText || "").trim();
    const replyMatch = text.match(/\[GOLEM_REPLY\]([\s\S]*?)(?=\[\/?GOLEM_[A-Z]+\]|$)/i);
    if (replyMatch && replyMatch[1]) return replyMatch[1].trim();
    if (/\[GOLEM_(MEMORY|ACTION|REPLY)\]/i.test(text)) return "";
    return text.replace(/^(?:\[Golem\]|Golem:)\s*/i, "").trim();
}

function formatTime(value?: string | null): string {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString("zh-TW", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    });
}

function mentionMatch(input: string) {
    return String(input || "").match(/(^|\s)@([^\s@]*)$/);
}

export default function DirectChatPage() {
    const { locale } = useI18n();
    const isEnglish = locale === "en";
    const { activeGolem } = useGolem();
    const effectiveGolem = activeGolem || "golem_A";
    const [sessions, setSessions] = useState<ChatSession[]>([]);
    const [activeSessionId, setActiveSessionId] = useState<string>("");
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [completedTyping, setCompletedTyping] = useState<Set<string>>(new Set());
    const [watchlistGroups, setWatchlistGroups] = useState<WatchlistGroup[]>([]);
    const [agentProfile, setAgentProfile] = useState<AgentProfile | null>(null);
    const [lastAgentMeta, setLastAgentMeta] = useState<{
        agentModeLabel?: string;
        memoryDepthLabel?: string;
        enabledCapabilityLabels?: string[];
        stockRefs?: StockRef[];
        firewallHits?: number;
        aiRouting?: {
            preferredSource?: "user-api" | "site-gemini-pool" | "local-ollama";
        };
    } | null>(null);
    const [selectedStocks, setSelectedStocks] = useState<StockRef[]>([]);
    const [input, setInput] = useState("");
    const [isLoadingSessions, setIsLoadingSessions] = useState(true);
    const [isLoadingMessages, setIsLoadingMessages] = useState(false);
    const [isSending, setIsSending] = useState(false);
    const [menuSessionId, setMenuSessionId] = useState<string>("");
    const [renamingSessionId, setRenamingSessionId] = useState<string>("");
    const [renameValue, setRenameValue] = useState("");
    const [mentionIndex, setMentionIndex] = useState(0);
    const [messageAnimationsEnabled, setMessageAnimationsEnabled] = useState(true);
    const [messageAnimationToken, setMessageAnimationToken] = useState(0);
    const scrollRef = useRef<HTMLDivElement>(null);
    const initialMessageAnimationPlayedRef = useRef(false);
    const animationStopTimerRef = useRef<number | null>(null);

    const watchlistItems = useMemo(() => {
        return watchlistGroups.flatMap((group) =>
            group.items.map((item) => ({
                name: item.name,
                symbol: item.symbol,
                yahooSymbol: item.yahooSymbol || item.symbol,
                market: item.market,
                groupName: group.name,
            }))
        );
    }, [watchlistGroups]);

    const currentMention = useMemo(() => {
        const match = mentionMatch(input);
        return match ? match[2].trim().toLowerCase() : null;
    }, [input]);

    const mentionOptions = useMemo(() => {
        if (currentMention === null) return [];
        const query = currentMention;
        return watchlistItems
            .filter((item) => {
                const symbol = String(item.yahooSymbol || item.symbol).toLowerCase();
                const plainSymbol = symbol.replace(/\.(tw|two)$/i, "");
                const name = String(item.name || "").toLowerCase();
                return !query || symbol.includes(query) || plainSymbol.includes(query) || name.includes(query);
            })
            .slice(0, 8);
    }, [currentMention, watchlistItems]);

    const loadSessions = useCallback(async (preferredId?: string, options: { showLoading?: boolean } = {}) => {
        const showLoading = options.showLoading !== false;
        if (showLoading) setIsLoadingSessions(true);
        try {
            const data = await apiGet<{ sessions?: ChatSession[] }>(
                `/api/chat/sessions?golemId=${encodeURIComponent(effectiveGolem)}`
            );
            const list = Array.isArray(data.sessions) ? data.sessions : [];
            if (list.length === 0) {
                const created = await apiPostWrite<{ session: ChatSession }>("/api/chat/sessions", {
                    golemId: effectiveGolem,
                    title: "新的對話",
                });
                setSessions(created.session ? [created.session] : []);
                setActiveSessionId(created.session?.id || "");
                return;
            }
            setSessions(list);
            setActiveSessionId((current) => {
                const resolved = preferredId || current || list[0]?.id || "";
                return list.some((item) => item.id === resolved) ? resolved : list[0]?.id || "";
            });
        } finally {
            if (showLoading) setIsLoadingSessions(false);
        }
    }, [effectiveGolem]);

    const stopMessageAnimationsSoon = useCallback(() => {
        if (animationStopTimerRef.current !== null) {
            window.clearTimeout(animationStopTimerRef.current);
        }
        animationStopTimerRef.current = window.setTimeout(() => {
            setMessageAnimationsEnabled(false);
            animationStopTimerRef.current = null;
        }, 650);
    }, []);

    const replayMessageAnimations = useCallback(() => {
        setMessageAnimationToken((value) => value + 1);
        setMessageAnimationsEnabled(true);
        stopMessageAnimationsSoon();
    }, [stopMessageAnimationsSoon]);

    const loadMessages = useCallback(async (sessionId: string, options: { showLoading?: boolean } = {}) => {
        if (!sessionId) {
            setMessages([]);
            return;
        }
        const showLoading = options.showLoading !== false;
        if (showLoading) setIsLoadingMessages(true);
        try {
            const data = await apiGet<{ messages?: ChatMessage[] }>(`/api/chat/sessions/${sessionId}/messages`);
            const list = Array.isArray(data.messages) ? data.messages : [];
            setMessages(list);
            setCompletedTyping(new Set(list.map((item) => item.id)));
            if (!initialMessageAnimationPlayedRef.current) {
                initialMessageAnimationPlayedRef.current = true;
                setMessageAnimationToken((value) => value + 1);
                setMessageAnimationsEnabled(true);
                stopMessageAnimationsSoon();
            } else {
                setMessageAnimationsEnabled(false);
            }
        } finally {
            if (showLoading) setIsLoadingMessages(false);
        }
    }, [stopMessageAnimationsSoon]);

    useEffect(() => {
        return () => {
            if (animationStopTimerRef.current !== null) {
                window.clearTimeout(animationStopTimerRef.current);
            }
        };
    }, []);

    useEffect(() => {
        loadSessions(undefined, { showLoading: true }).catch((error) => console.error("頛?予摰文仃??", error));
    }, [loadSessions]);

    useEffect(() => {
        loadMessages(activeSessionId, { showLoading: true }).catch((error) => console.error("頛閮憭望?:", error));
    }, [activeSessionId, loadMessages]);

    useEffect(() => {
        const loadWatchlist = async () => {
            try {
                const data = await apiGet<{ groups?: WatchlistGroup[] }>("/api/stocks/watchlist");
                setWatchlistGroups(Array.isArray(data.groups) ? data.groups : []);
            } catch (error) {
                console.warn("頛?釣皜憭望?:", error);
            }
        };
        loadWatchlist();
    }, []);

    useEffect(() => {
        const loadAgentProfile = async () => {
            try {
                const data = await apiGet<AgentProfileResponse>("/api/agent/profile");
                if (data.profile) setAgentProfile(data.profile);
            } catch (error) {
                console.warn("霈??Agent 閮剖?憭望?:", error);
            }
        };
        loadAgentProfile();
    }, []);

    useEffect(() => {
        const handler = (payload: unknown) => {
            if (!isRecord(payload)) return;
            const data = payload as SocketLogPayload;
            if (!data.sessionId || data.sessionId !== activeSessionId) return;
            if (data.golemId && data.golemId !== effectiveGolem) return;

            const type = typeof data.type === "string" ? data.type : "";
            const raw = typeof data.msg === "string" ? data.msg : "";
            if (!raw) return;

            if (type === "thinking") {
                setMessages((prev) => [
                    ...prev.filter((item) => !item.isThinking),
                    {
                        id: `thinking-${data.sessionId}-${Date.now()}`,
                        role: "assistant",
                        content: "?葉",
                        isThinking: true,
                        createdAt: new Date().toISOString(),
                    },
                ]);
                return;
            }

            if (type !== "agent" && type !== "approval") return;
            const { sender, content } = stripSender(raw);
            if (sender === "User" || sender === "WebUser") return;
            const cleaned = cleanAssistantReply(String(data.raw || content));
            if (!cleaned) return;

            setMessages((prev) => [
                ...prev.filter((item) => !item.isThinking),
                {
                    id: `reply-${data.sessionId}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
                    role: "assistant",
                    content: cleaned,
                    createdAt: new Date().toISOString(),
                },
            ]);
            setTimeout(() => loadSessions(data.sessionId, { showLoading: false }).catch(() => {}), 300);
        };

        socket.on("log", handler);
        return () => {
            socket.off("log", handler);
        };
    }, [effectiveGolem, activeSessionId, loadSessions]);

    useEffect(() => {
        if (!scrollRef.current) return;
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }, [messages, isLoadingMessages]);

    useEffect(() => {
        if (mentionIndex < mentionOptions.length) return;
        setMentionIndex(0);
    }, [mentionIndex, mentionOptions.length]);

    const createSession = async () => {
        if (!effectiveGolem) return;
        const data = await apiPostWrite<{ session: ChatSession }>("/api/chat/sessions", {
            golemId: effectiveGolem,
            title: "新的對話",
        });
        if (data.session) {
            setSessions((prev) => [data.session, ...prev]);
            setActiveSessionId(data.session.id);
            setMessages([]);
        }
    };

    const updateSession = async (sessionId: string, patch: Partial<Pick<ChatSession, "title" | "pinned">>) => {
        const data = await apiPutWrite<{ session: ChatSession }>(`/api/chat/sessions/${sessionId}`, patch);
        if (data.session) {
            setSessions((prev) => prev.map((item) => item.id === sessionId ? data.session : item));
        }
        setMenuSessionId("");
    };

    const deleteSession = async (sessionId: string) => {
        await apiDeleteWrite(`/api/chat/sessions/${sessionId}`);
        const next = sessions.filter((item) => item.id !== sessionId);
        setSessions(next);
        if (activeSessionId === sessionId) {
            setActiveSessionId(next[0]?.id || "");
            setMessages([]);
        }
        setMenuSessionId("");
    };

    const insertStockMention = (stock: StockRef) => {
        setInput((current) => {
            const match = mentionMatch(current);
            if (!match || match.index === undefined) return `${current}@${stock.name} `;
            const before = current.slice(0, match.index) + match[1];
            return `${before}@${stock.name} `;
        });
        setSelectedStocks((prev) => {
            const key = String(stock.yahooSymbol || stock.symbol).toUpperCase();
            if (prev.some((item) => String(item.yahooSymbol || item.symbol).toUpperCase() === key)) return prev;
            return [...prev, stock];
        });
        setMentionIndex(0);
    };

    const getStocksReferencedInMessage = (message: string) => {
        const text = String(message || "").toLowerCase();
        return selectedStocks.filter((stock) => {
            const aliases = [stock.name, stock.symbol, stock.yahooSymbol]
                .filter(Boolean)
                .map((value) => `@${String(value).toLowerCase()}`);
            return aliases.some((alias) => text.includes(alias));
        });
    };

    const handleSend = async () => {
        const raw = input.trim();
        if (!effectiveGolem || !activeSessionId || !raw || isSending) return;
        setIsSending(true);
        const refs = getStocksReferencedInMessage(raw);
        const localMessage: ChatMessage = {
            id: `local-user-${Date.now()}`,
            role: "user",
            content: raw,
            stockRefs: refs,
            createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, localMessage]);
        setInput("");
        setSelectedStocks([]);

        try {
            const result = await apiPostWrite<{
                session?: ChatSession;
                agentMeta?: {
                    agentModeLabel?: string;
                    memoryDepthLabel?: string;
                    enabledCapabilityLabels?: string[];
                    stockRefs?: StockRef[];
                    firewallHits?: number;
                    aiRouting?: {
                        preferredSource?: "user-api" | "site-gemini-pool" | "local-ollama";
                    };
                };
            }>("/api/chat", {
                golemId: effectiveGolem,
                sessionId: activeSessionId,
                displayMessage: raw,
                stockRefs: refs,
                agentMode: agentProfile?.agentMode,
                memoryDepth: agentProfile?.memoryDepth,
                enabledCapabilities: agentProfile?.enabledCapabilities,
            });
            if (result.agentMeta) setLastAgentMeta(result.agentMeta);
            if (result.session) {
                setSessions((prev) => {
                    const exists = prev.some((session) => session.id === result.session?.id);
                    if (!exists) return [result.session as ChatSession, ...prev];
                    return prev.map((session) => session.id === result.session?.id ? { ...session, ...result.session } as ChatSession : session);
                });
            }
            setTimeout(() => loadSessions(activeSessionId, { showLoading: false }).catch(() => {}), 250);
            [1800, 6000, 15000, 30000].forEach((delayMs) => {
                setTimeout(() => {
                    loadMessages(activeSessionId, { showLoading: false }).catch(() => {});
                    loadSessions(activeSessionId, { showLoading: false }).catch(() => {});
                }, delayMs);
            });
        } catch (error) {
            setMessages((prev) => [
                ...prev.filter((item) => !item.isThinking),
                {
                    id: `local-error-${Date.now()}`,
                    role: "system",
                    content: `送出失敗：${error instanceof Error ? error.message : "未知錯誤"}`,
                    createdAt: new Date().toISOString(),
                },
            ]);
        } finally {
            setIsSending(false);
        }
    };

    const handleInputKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (isImeComposing(event)) return;
        if (mentionOptions.length > 0 && currentMention !== null) {
            if (event.key === "ArrowDown") {
                event.preventDefault();
                setMentionIndex((prev) => (prev + 1) % mentionOptions.length);
                return;
            }
            if (event.key === "ArrowUp") {
                event.preventDefault();
                setMentionIndex((prev) => (prev - 1 + mentionOptions.length) % mentionOptions.length);
                return;
            }
            if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                insertStockMention(mentionOptions[mentionIndex]);
                return;
            }
            if (event.key === "Escape") {
                event.preventDefault();
                setInput((value) => value.replace(/@([^\s@]*)$/, ""));
                return;
            }
        }
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            handleSend();
        }
    };

    const activeSession = sessions.find((item) => item.id === activeSessionId);

    return (
        <div className="flex h-[calc(100vh-5.5rem)] overflow-hidden rounded-lg border border-border bg-background/60 text-foreground">
            <aside className="hidden w-72 shrink-0 border-r border-border bg-card/70 md:flex md:flex-col">
                <div className="flex items-center justify-between border-b border-border p-3">
                    <div>
                        <p className="text-sm font-semibold">AI 聊天</p>
                    </div>
                    <button
                        onClick={createSession}
                        className="rounded-md border border-border bg-secondary p-2 text-muted-foreground transition hover:text-foreground"
                        title="新增對話"
                    >
                        <Plus className="h-4 w-4" />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-2">
                    {isLoadingSessions ? (
                        <GolemLoading label="載入對話" className="p-3" compact />
                    ) : sessions.length === 0 ? (
                        <div className="p-4 text-sm text-muted-foreground">目前沒有對話</div>
                    ) : (
                        <div className="space-y-1">
                            {sessions.map((session) => (
                                <div key={session.id} className="relative">
                                    <button
                                        onClick={() => setActiveSessionId(session.id)}
                                        onContextMenu={(event) => {
                                            event.preventDefault();
                                            setMenuSessionId(session.id);
                                        }}
                                        className={cn(
                                            "group flex w-full items-center gap-2 rounded-md px-3 py-2 text-left transition",
                                            activeSessionId === session.id
                                                ? "bg-cyan-400/15 text-cyan-50"
                                                : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
                                        )}
                                    >
                                        {session.pinned ? <Pin className="h-3.5 w-3.5 shrink-0" /> : <Bot className="h-3.5 w-3.5 shrink-0" />}
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-sm font-medium">{session.title || "新的對話"}</p>
                                            <p className="truncate text-[11px] text-muted-foreground">{formatTime(session.lastMessageAt || session.updatedAt)}</p>
                                        </div>
                                        <span
                                            role="button"
                                            tabIndex={0}
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                setMenuSessionId(menuSessionId === session.id ? "" : session.id);
                                            }}
                                            onKeyDown={(event) => {
                                                if (event.key === "Enter") setMenuSessionId(menuSessionId === session.id ? "" : session.id);
                                            }}
                                            className="rounded p-1 opacity-0 transition hover:bg-background/70 group-hover:opacity-100"
                                        >
                                            <MoreVertical className="h-4 w-4" />
                                        </span>
                                    </button>

                                    <AnimatePresence>
                                        {menuSessionId === session.id && (
                                            <motion.div
                                                initial={{ opacity: 0, y: -4 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                exit={{ opacity: 0, y: -4 }}
                                                className="absolute right-2 top-9 z-20 w-44 rounded-md border border-border bg-popover p-1 shadow-xl"
                                            >
                                                <button
                                                    onClick={() => updateSession(session.id, { pinned: !session.pinned })}
                                                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-secondary"
                                                >
                                                    {session.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                                                    {session.pinned ? "取消置頂" : "置頂"}
                                                </button>
                                                <button
                                                    onClick={() => {
                                                        setRenamingSessionId(session.id);
                                                        setRenameValue(session.title || "");
                                                        setMenuSessionId("");
                                                    }}
                                                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-secondary"
                                                >
                                                    <Pencil className="h-4 w-4" />
                                                    重新命名
                                                </button>
                                                <button
                                                    onClick={() => deleteSession(session.id)}
                                                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-red-300 hover:bg-red-500/10"
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                    刪除
                                                </button>
                                            </motion.div>
                                        )}
                                    </AnimatePresence>

                                    {renamingSessionId === session.id && (
                                        <div className="absolute inset-x-1 top-1 z-30 rounded-md border border-cyan-400/40 bg-background p-2 shadow-xl">
                                            <input
                                                autoFocus
                                                value={renameValue}
                                                onChange={(event) => setRenameValue(event.target.value)}
                                                onKeyDown={(event) => {
                                                    if (event.key === "Enter") {
                                                        updateSession(session.id, { title: renameValue.trim() || "新的對話" });
                                                        setRenamingSessionId("");
                                                    }
                                                    if (event.key === "Escape") setRenamingSessionId("");
                                                }}
                                                className="w-full rounded border border-border bg-secondary px-2 py-1 text-sm outline-none focus:border-cyan-400"
                                            />
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </aside>

            <main className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center justify-between border-b border-border bg-card/50 px-4 py-3">
                    <div className="min-w-0">
                        <div className="mb-1 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                            <span className="rounded border border-border/70 px-2 py-0.5">
                                {isEnglish ? "Steady Assistant" : (agentProfile?.statusSummary?.agentModeLabel || lastAgentMeta?.agentModeLabel || "穩健助理")}
                            </span>
                            <span className="rounded border border-border/70 px-2 py-0.5">
                                {isEnglish ? "Medium Memory" : (agentProfile?.statusSummary?.memoryDepthLabel || lastAgentMeta?.memoryDepthLabel || "中等記憶")}
                            </span>
                            <span className="rounded border border-border/70 px-2 py-0.5">
                                {isEnglish ? "Refs" : "引用"} {selectedStocks.length} {isEnglish ? "stocks" : "檔股票"}
                            </span>
                            {(lastAgentMeta?.firewallHits || 0) > 0 && (
                                <span className="rounded border border-amber-400/30 px-2 py-0.5 text-amber-300">
                                    {isEnglish ? "Protected data skipped" : "已略過受保護資訊"}
                                </span>
                            )}
                            <span className="rounded border border-border/70 px-2 py-0.5">
                                {lastAgentMeta?.aiRouting?.preferredSource === "user-api"
                                    ? (isEnglish ? "Using your API" : "使用你的 API")
                                    : (isEnglish ? "Using site API pool" : "使用站台 API 分流")}
                            </span>
                        </div>
                        <p className="truncate text-base font-semibold">{activeSession?.title || (isEnglish ? "AI Chat" : "AI 聊天")}</p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={replayMessageAnimations}
                            className="rounded-md border border-border bg-secondary p-2 text-muted-foreground transition hover:text-foreground"
                            title={isEnglish ? "Replay entrance animation" : "重播進場動畫"}
                            aria-label={isEnglish ? "Replay entrance animation" : "重播進場動畫"}
                        >
                            <RefreshCw className="h-4 w-4" />
                        </button>
                        <button
                            onClick={createSession}
                            className="md:hidden rounded-md border border-border bg-secondary p-2 text-muted-foreground"
                            title={isEnglish ? "New chat" : "新增對話"}
                        >
                            <Plus className="h-4 w-4" />
                        </button>
                    </div>
                </div>

                <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-5">
                    {isLoadingMessages ? (
                        <GolemLoading label={isEnglish ? "Loading messages" : "載入訊息"} className="justify-center py-10" />
                    ) : messages.length === 0 ? (
                        <SmoothPanel
                            key={`empty-${messageAnimationToken}`}
                            animateOnMount={messageAnimationsEnabled}
                            className="mx-auto mt-16 max-w-xl text-center"
                        >
                            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-cyan-400/20 bg-cyan-400/10 text-cyan-200">
                                <Bot className="h-6 w-6" />
                            </div>
                            <h2 className="text-lg font-semibold">{isEnglish ? "Start an investment discussion" : "開始一段投資討論"}</h2>
                            <p className="mt-2 text-sm text-muted-foreground">
                                {isEnglish
                                    ? "Ask a question or type @ to reference stocks from your watchlist. AI will use quotes, chart context, and news in the answer."
                                    : "可以輸入問題，也可以用 @ 引用關注清單股票，AI 會把該股票的行情、圖表與新聞一起納入回答。"}
                            </p>
                        </SmoothPanel>
                    ) : (
                        <div className="mx-auto flex max-w-4xl flex-col gap-4">
                            {messages.map((message, index) => {
                                const isUser = message.role === "user";
                                const canType = message.role === "assistant" && !message.isThinking && !completedTyping.has(message.id);
                                return (
                                    <SmoothPanel
                                        key={`${message.id}-${messageAnimationToken}`}
                                        animateOnMount={messageAnimationsEnabled}
                                        delay={Math.min(index * 0.01, 0.08)}
                                        className={cn("flex", isUser ? "justify-end" : "justify-start")}
                                    >
                                        <div className={cn("max-w-[86%] rounded-lg border px-4 py-3 shadow-sm", isUser
                                            ? "border-cyan-400/20 bg-cyan-400/10 text-cyan-50"
                                            : message.role === "system"
                                                ? "border-amber-400/20 bg-amber-400/10 text-amber-100"
                                                : "border-border bg-card/80 text-foreground"
                                        )}>
                                            {message.stockRefs && message.stockRefs.length > 0 && (
                                                <div className="mb-2 flex flex-wrap gap-1.5">
                                                    {message.stockRefs.map((stock) => (
                                                        <span key={stock.yahooSymbol || stock.symbol} className="rounded border border-cyan-400/25 bg-cyan-400/10 px-2 py-0.5 text-[11px] text-cyan-100">
                                                            @{stock.name} {stock.yahooSymbol || stock.symbol}
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                            {message.isThinking ? (
                                                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                                    <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
                                                    <span>{isEnglish ? "Thinking" : "思考中"}</span>
                                                </div>
                                            ) : isUser ? (
                                                <p className="whitespace-pre-wrap text-sm leading-relaxed">{message.content}</p>
                                            ) : canType ? (
                                                <Typewriter
                                                    content={message.content}
                                                    onComplete={() => setCompletedTyping((prev) => new Set(prev).add(message.id))}
                                                />
                                            ) : (
                                                <div className="prose prose-sm max-w-none dark:prose-invert prose-p:my-1 prose-pre:my-2 prose-ul:my-1 prose-ol:my-1">
                                                    <ChatMarkdown content={message.content} />
                                                </div>
                                            )}
                                        </div>
                                    </SmoothPanel>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="border-t border-border bg-card/70 p-3">
                    <div className="mx-auto max-w-4xl">
                        {selectedStocks.length > 0 && (
                            <div className="mb-2 flex flex-wrap gap-2">
                                {selectedStocks.map((stock) => (
                                    <button
                                        key={stock.yahooSymbol || stock.symbol}
                                        onClick={() => setSelectedStocks((prev) => prev.filter((item) => item.yahooSymbol !== stock.yahooSymbol))}
                                        className="flex items-center gap-1 rounded-md border border-cyan-400/25 bg-cyan-400/10 px-2 py-1 text-xs text-cyan-100"
                                    >
                                        @{stock.name} {stock.yahooSymbol || stock.symbol}
                                        <X className="h-3 w-3" />
                                    </button>
                                ))}
                            </div>
                        )}

                        <div className="relative">
                            <AnimatePresence>
                                {mentionOptions.length > 0 && currentMention !== null && (
                                    <motion.div
                                        initial={{ opacity: 0, y: 6 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: 6 }}
                                        className="absolute bottom-full left-0 mb-2 w-full max-w-lg overflow-hidden rounded-lg border border-border bg-popover shadow-2xl"
                                    >
                                        <div className="border-b border-border px-3 py-2 text-xs text-muted-foreground">
                                            {isEnglish ? "Select a watchlist stock" : "選擇關注清單股票"}
                                        </div>
                                        <div className="max-h-72 overflow-y-auto p-1">
                                            {mentionOptions.map((stock, index) => (
                                                <button
                                                    key={`${stock.yahooSymbol}-${stock.groupName}`}
                                                    onMouseEnter={() => setMentionIndex(index)}
                                                    onClick={() => insertStockMention(stock)}
                                                    className={cn("flex w-full items-center justify-between rounded-md px-3 py-2 text-left transition",
                                                        mentionIndex === index ? "bg-cyan-400/15 text-cyan-50" : "hover:bg-secondary"
                                                    )}
                                                >
                                                    <span>
                                                        <span className="font-medium">{stock.name}</span>
                                                        <span className="ml-2 text-xs text-muted-foreground">{stock.yahooSymbol || stock.symbol}</span>
                                                    </span>
                                                    <span className="text-xs text-muted-foreground">{stock.groupName}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>

                            <textarea
                                value={input}
                                onChange={(event) => setInput(event.target.value)}
                                onKeyDown={handleInputKeyDown}
                                placeholder={isEnglish ? "Ask a question, or type @ to reference a stock" : "輸入問題，或輸入 @ 引用關注股票"}
                                disabled={!activeSessionId || isSending}
                                rows={2}
                                className="max-h-40 min-h-[64px] w-full resize-none rounded-lg border border-border bg-background px-4 py-3 pr-14 text-sm leading-relaxed outline-none transition focus:border-cyan-400/70 focus:ring-1 focus:ring-cyan-400/30 disabled:cursor-not-allowed disabled:opacity-60"
                            />
                            <button
                                onClick={handleSend}
                                disabled={!activeSessionId || !input.trim() || isSending}
                                className={cn("absolute bottom-3 right-3 rounded-md p-2 transition",
                                    !activeSessionId || !input.trim() || isSending
                                        ? "text-muted-foreground"
                                        : "bg-cyan-400 text-slate-950 hover:bg-cyan-300"
                                )}
                                title="?"
                            >
                                {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                            </button>
                        </div>
                    </div>
                </div>
            </main>
        </div>
    );
}
