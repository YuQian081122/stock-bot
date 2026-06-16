// ============================================================
// ?? Golem Brain (Multi-Backend) - Clean Architecture Facade
// ============================================================
const path = require('path');
const fs = require('fs');
const ConfigManager = require('../config');
const DOMDoctor = require('../services/DOMDoctor');
const OllamaClient = require('../services/OllamaClient');
const LMStudioClient = require('../services/LMStudioClient');
const GeminiApiClient = require('../services/GeminiApiClient');
const { AiApiProviderClient, getConfiguredProvider } = require('../services/AiApiProviderService');
const { getAiRoutingService } = require('../services/AiRoutingService');
const { buildStockHelperIdentitySystem } = require('../services/StockHelperIdentity');
const ProjectContextService = require('../services/ProjectContextService');
const { LanceDBProDriver, SystemNativeDriver } = require('../../packages/memory');

const BrowserLauncher = require('./BrowserLauncher');
const { ProtocolFormatter } = require('../../packages/protocol');
const PageInteractor = require('./PageInteractor');
const ChatLogManager = require('../managers/ChatLogManager');
const SkillIndexManager = require('../managers/SkillIndexManager');
const ToolVectorIndex = require('../managers/ToolVectorIndex');
const ToolRouter = require('../managers/ToolRouter');
const NodeRouter = require('./NodeRouter');
const WikiManager = require('../managers/WikiManager');
const { URLS } = require('./constants');
const { withRetry } = require('../utils/RetryUtils');
const UserProfileManager = require('../managers/UserProfileManager');
const { toolsetManager, SCENE_TOOLSETS } = require('../managers/ToolsetManager');
const { hookSystem } = require('./HookSystem'); // ??[OpenHarness-inspired] Global Hook System
const MCPToolCatalog = require('../mcp/MCPToolCatalog');


// ============================================================
// ?? Golem Brain (Gemini Web + Ollama + LM Studio) - Multi-Engine + Titan Protocol
// ============================================================
class GolemBrain {
    constructor(options = {}) {
        // ?? 撖阡?霅?身摰???
        this.golemId = options.golemId || 'default';
        this.userDataDir = options.userDataDir || path.resolve(ConfigManager.CONFIG.USER_DATA_DIR || './golem_memory');
        this.skillIndex = new SkillIndexManager(this.userDataDir);
        this.toolRouter = new ToolRouter({ userDataDir: this.userDataDir });
        this.toolVectorIndex = null; // 撱園????蝑?memoryDriver embedder 撠梁?敺?撱箇?

        this._isSharedSessionWorker = !!options.sharedSessionWorker;
        this._ownsBrowserContext = !this._isSharedSessionWorker;
        this._toolsetOverrideScene = options.toolsetScene || null;
        this._toolsetOverrideTools = Array.isArray(options.toolsetTools)
            ? options.toolsetTools.map(s => String(s || '').toLowerCase()).filter(Boolean)
            : null;
        if (!this._toolsetOverrideTools && this._toolsetOverrideScene && toolsetManager.resolveToolsForScene) {
            const resolved = toolsetManager.resolveToolsForScene(String(this._toolsetOverrideScene).toLowerCase());
            if (resolved) {
                this._toolsetOverrideTools = resolved.map(s => String(s || '').toLowerCase()).filter(Boolean);
            }
        }
        this._disableHistoricalMemoryInjection = !!options.disableHistoricalMemoryInjection;

        // ?? ?汗?函?????
        this.context = options.context || null; // Playwright BrowserContext
        this.page = options.page || null;
        this.cdpSession = null;

        // ?? DOM 靽桀儔?? ??
        this.doctor = new DOMDoctor();
        this.selectors = this.doctor.loadSelectors();

        // ?? 閮撘? ??
        const requestedMode = ConfigManager.cleanEnv(process.env.GOLEM_MEMORY_MODE || 'lancedb-pro').toLowerCase() || 'lancedb-pro';
        const isIntelMac = process.platform === 'darwin' && process.arch === 'x64';
        let effectiveMode = requestedMode;

        // Intel Mac may not have a compatible LanceDB native binary, so use the native driver there.
        if (requestedMode === 'native' || requestedMode === 'system') {
            effectiveMode = 'native';
            this.memoryDriver = new SystemNativeDriver();
        } else if (isIntelMac) {
            effectiveMode = 'native';
            console.warn('[Memory] Intel Mac detected; falling back to SystemNativeDriver.');
            this.memoryDriver = new SystemNativeDriver();
        } else {
            effectiveMode = 'lancedb-pro';
            this.memoryDriver = new LanceDBProDriver();
        }

        console.log(`?? [System] 閮撘?璅∪?(隢?): ${requestedMode.toUpperCase()} (Golem: ${this.golemId})`);
        console.log(`?? [System] 閮撘?璅∪?(撖阡?): ${effectiveMode.toUpperCase()} (Golem: ${this.golemId})`);

        // ?? 撠店?亥? ??
        this.chatLogManager = new ChatLogManager({
            golemId: this.golemId,
            logDir: options.logDir || ConfigManager.LOG_BASE_DIR
        });

        // ?? Wiki ?亥?摨???
        this.wikiManager = new WikiManager(this.userDataDir);
        this.wikiManager.init();

        // ?? Backend Selection ??
        this.backend = ConfigManager.CONFIG.GOLEM_BACKEND || 'ai-api';
        this.ollamaClient = this.backend === 'ollama' ? new OllamaClient() : null;
        this.lmStudioClient = this.backend === 'lmstudio' ? new LMStudioClient() : null;
        this.geminiApiClient = this.backend === 'gemini-api' ? new GeminiApiClient() : null;
        this.aiApiProviderClient = this.backend === 'ai-api' ? new AiApiProviderClient() : null;
        this.aiRoutingService = getAiRoutingService();
        this.isInitialized = false;
        this._apiBootInjected = { ollama: false, lmstudio: false };
        
        // ?? 撖阡???望?餈質馱 ??
        this.browserStartTime = null;

        // ?? [Phase 2] 雿輻?遣璅?(Hermes/Honcho-inspired) ??
        this.userProfile = new UserProfileManager(this.userDataDir);

        // ?? [Phase 2] ?湔?極?琿?蝞∠? ??
        this.toolsetManager = toolsetManager;
        this.projectContextService = new ProjectContextService();
        this._backgroundMemoryInjectionTask = null;
        this._initPromise = null;
        this._transportState = options.transportState || { queue: Promise.resolve() };
        this._toolVectorSyncPromise = null;
        this._toolVectorSyncQueued = false;
        this._personaTurnContextCache = null;
        this._personaTurnContextMtimeMs = 0;
        this.autonomyManager = null;
        this._baseSystemPrompt = '';

        // ?? [OpenHarness-inspired] Hook System ??????????????????
        // ?典??桐?嚗?璅∠??舫? brain.hookSystem ?? pre/post_tool_use handler
        this.hookSystem = hookSystem;
    }

    _isApiBackend(backend = this.backend) {
        return backend === 'ollama' || backend === 'lmstudio' || backend === 'gemini-api' || backend === 'ai-api';
    }

    _getApiBackendLabel(backend = this.backend) {
        if (backend === 'ollama') return 'Ollama';
        if (backend === 'lmstudio') return 'LM Studio';
        if (backend === 'gemini-api') return 'Gemini API';
        if (backend === 'ai-api') return getConfiguredProvider(ConfigManager.CONFIG).label || 'AI API';
        return 'API';
    }

    _ensureApiClient(backend = this.backend) {
        if (backend === 'ollama') {
            if (!this.ollamaClient) this.ollamaClient = new OllamaClient();
            return this.ollamaClient;
        }
        if (backend === 'lmstudio') {
            if (!this.lmStudioClient) this.lmStudioClient = new LMStudioClient();
            return this.lmStudioClient;
        }
        if (backend === 'gemini-api') {
            if (!this.geminiApiClient) this.geminiApiClient = new GeminiApiClient();
            return this.geminiApiClient;
        }
        if (backend === 'ai-api') {
            if (!this.aiApiProviderClient) this.aiApiProviderClient = new AiApiProviderClient();
            return this.aiApiProviderClient;
        }
        return null;
    }

    _getApiBrainModel(backend = this.backend) {
        if (backend === 'ollama') return ConfigManager.CONFIG.OLLAMA_BRAIN_MODEL;
        if (backend === 'lmstudio') return ConfigManager.CONFIG.LMSTUDIO_BRAIN_MODEL;
        if (backend === 'gemini-api') return ConfigManager.CONFIG.GEMINI_API_MODEL;
        if (backend === 'ai-api') return ConfigManager.CONFIG.AI_API_MODEL || getConfiguredProvider(ConfigManager.CONFIG).model;
        return '';
    }

    _createInitMetrics(forceReload = false) {
        return {
            backend: this.backend,
            forceReload: !!forceReload,
            startedAt: Date.now(),
            segments: {}
        };
    }

    _markInitSegment(metrics, key, startMs) {
        if (!metrics || !key) return;
        metrics.segments[key] = Math.max(0, Date.now() - startMs);
    }

    _finalizeInitMetrics(metrics, status = 'ok', error = null, extra = {}) {
        if (!metrics) return null;
        const payload = {
            backend: metrics.backend,
            forceReload: metrics.forceReload,
            status,
            totalMs: Math.max(0, Date.now() - metrics.startedAt),
            segments: metrics.segments,
            ...extra
        };

        if (error) {
            payload.error = error.message || String(error);
        }

        this.lastInitMetrics = payload;

        if (status === 'ok') {
            console.log(`?梧? [InitMetrics][${this.golemId}] ${JSON.stringify(payload)}`);
        } else if (status === 'skip') {
            console.log(`?梧? [InitMetrics][${this.golemId}] skip: ${JSON.stringify(payload)}`);
        } else {
            console.warn(`?梧? [InitMetrics][${this.golemId}] fail: ${JSON.stringify(payload)}`);
        }

        return payload;
    }

    // ??? Public API (???詨捆) ?????????????????????????????

    /**
     * ???汗?具??嗅??釣?亦頂蝯?Prompt
     * @param {boolean} [forceReload=false] - ?臬撘瑕?頛
     */
    async init(forceReload = false) {
        if (this._initPromise) {
            console.log(`??[Brain][${this.golemId}] ???歇?券脰?銝哨?蝑??暹?瘚?摰?${forceReload ? ' 敺?撘瑕??' : ''}...`);
            try {
                await this._initPromise;
            } catch (e) {
                if (!forceReload) throw e;
            }
            if (!forceReload) return;
        }

        const initPromise = this._initUnsafe(forceReload);
        this._initPromise = initPromise;
        try {
            return await initPromise;
        } finally {
            if (this._initPromise === initPromise) {
                this._initPromise = null;
            }
        }
    }

    async _initUnsafe(forceReload = false) {
        console.log(`[Brain] Initializing backend (forceReload: ${forceReload})...`);
        this.backend = ConfigManager.CONFIG.GOLEM_BACKEND || this.backend || 'ai-api';
        const metrics = this._createInitMetrics(forceReload);

        try {
            // API backend (Ollama / LM Studio / Gemini API / AI API) does not need a browser.
            if (this._isApiBackend()) {
                const backendLabel = this._getApiBackendLabel();
                const bootInjected = !!this._apiBootInjected[this.backend];
                if (this.isInitialized && !forceReload && bootInjected) {
                    console.log(`[Brain] ${backendLabel} already initialized; skipped duplicate init.`);
                    this._finalizeInitMetrics(metrics, 'skip', null, { reason: 'already_initialized' });
                    return;
                }
                this._ensureApiClient();

                // Initialize chat logs.
                {
                    const stageStart = Date.now();
                    await this.chatLogManager.init();
                    this._markInitSegment(metrics, 'chatlog_init', stageStart);
                }

                {
                    const stageStart = Date.now();
                    try {
                        const personaManager = require('../skills/core/persona');
                        if (personaManager.exists(this.userDataDir)) {
                            const personaData = personaManager.get(this.userDataDir);
                            const personaSkills = personaData.skills || [];
                            const { resolveEnabledSkills } = require('../skills/skillsConfig');
                            const enabledSet = resolveEnabledSkills(process.env.OPTIONAL_SKILLS || '', personaSkills);
                            await this.skillIndex.sync(Array.from(enabledSet));
                        } else {
                            console.log(`[Brain][${this.golemId}] Missing persona.json; skipped skill index sync.`);
                        }
                    } catch (e) {
                        console.warn('[Brain] Skill index sync failed:', e.message);
                    } finally {
                        this._markInitSegment(metrics, 'skill_index_sync', stageStart);
                    }
                }

                {
                    const stageStart = Date.now();
                    await this._initMemoryDriver();
                    this._markInitSegment(metrics, 'memory_driver_init', stageStart);
                }
                // ?? [ToolVectorIndex] ??郊撌亙??蝝Ｗ?嚗??餃?嚗?                this._syncToolVectorIndex().catch(e => console.warn('[ToolVectorIndex] ??郊憭望?:', e.message));

                {
                    const stageStart = Date.now();
                    this._linkDashboard();
                    this._markInitSegment(metrics, 'dashboard_link', stageStart);
                }

                this.isInitialized = true;

                if (forceReload || !bootInjected) {
                    const stageStart = Date.now();
                    this._apiBootInjected[this.backend] = true;
                    await this._injectSystemPrompt(forceReload, {
                        onProgress: this._startupProgressReporter || null,
                    });
                    this._markInitSegment(metrics, 'system_prompt_injection', stageStart);
                } else {
                    metrics.segments.system_prompt_injection = 0;
                }

                this._finalizeInitMetrics(metrics, 'ok');
                return;
            }

            if (this.context && !forceReload && this.isInitialized) {
                console.log('[Brain] Browser context already initialized; skipped duplicate init.');
                this._finalizeInitMetrics(metrics, 'skip', null, { reason: 'already_initialized' });
                return;
            }

            let isNewSession = false;

            // 1. ?? / ????汗??(Playwright ? Context)
            if (!this.context) {
                const stageStart = Date.now();
                console.log(`?? [System] Browser User Data Dir: ${this.userDataDir} (Golem: ${this.golemId})`);

                this.context = await BrowserLauncher.launch({
                    userDataDir: this.userDataDir,
                    headless: process.env.PLAYWRIGHT_HEADLESS,
                });
                this.browserStartTime = Date.now();
                this._markInitSegment(metrics, 'browser_launch', stageStart);
            } else {
                metrics.segments.browser_launch = 0;
            }

            // Prepare a browser page when using the web backend.
            if (!this.page) {
                const stageStart = Date.now();
                console.log('[System] Preparing browser page...');
                const pages = this.context.pages();
                this.page = pages.length > 0 ? pages[0] : await this.context.newPage();
                isNewSession = true;
                this._markInitSegment(metrics, 'page_prepare', stageStart);
            } else {
                metrics.segments.page_prepare = 0;
            }

            {
                const stageStart = Date.now();
                const targetBackend = this.backend === 'perplexity' ? 'perplexity' : 'gemini';
                await this._navigateToTarget(targetBackend);
                console.log(`?? [System] ${targetBackend === 'perplexity' ? 'Perplexity' : 'Gemini'} ?頛摰? (Golem: ${this.golemId})`);
                this._markInitSegment(metrics, 'navigate_target', stageStart);
            }

            // 2.5 ???隤恣? (撱箇??桅?)
            {
                const stageStart = Date.now();
                await this.chatLogManager.init();
                this._markInitSegment(metrics, 'chatlog_init', stageStart);
            }

            // 2.6 ?郊??賜揣撘 SQLite (?摰?撱箇?/閮剖?敺???)
            {
                const stageStart = Date.now();
                try {
                    const personaManager = require('../skills/core/persona');
                    if (personaManager.exists(this.userDataDir)) {
                        const personaData = personaManager.get(this.userDataDir);
                        const personaSkills = personaData.skills || [];
                        const { resolveEnabledSkills } = require('../skills/skillsConfig');

                        const enabledSet = resolveEnabledSkills(process.env.OPTIONAL_SKILLS || '', personaSkills);
                        await this.skillIndex.sync(Array.from(enabledSet));
                    } else {
                        console.log(`[Brain][${this.golemId}] Missing persona.json; skipped skill index sync.`);
                    }
                } catch (e) {
                    console.warn('[Brain] Skill index sync failed:', e.message);
                } finally {
                    this._markInitSegment(metrics, 'skill_index_sync', stageStart);
                }
            }

            // 3. ?????嗅???(?恍?蝝???
            {
                const stageStart = Date.now();
                await this._initMemoryDriver();
                this._markInitSegment(metrics, 'memory_driver_init', stageStart);
            }
                // ?? [ToolVectorIndex] ??郊撌亙??蝝Ｗ?嚗??餃?嚗?                this._syncToolVectorIndex().catch(e => console.warn('[ToolVectorIndex] ??郊憭望?:', e.message));

            // 4. Dashboard ?游? (?舫)
            {
                const stageStart = Date.now();
                this._linkDashboard();
                this._markInitSegment(metrics, 'dashboard_link', stageStart);
            }

            // 5. 璅????????脰? Boot 瘜典嚗??sendMessage() ?冽釣?交?????init()
            this.isInitialized = true;

            // 6. ?唳?閰? 瘜典蝟餌絞 Prompt
            if (forceReload || isNewSession) {
                const stageStart = Date.now();
                await this._injectSystemPrompt(forceReload, {
                    onProgress: this._startupProgressReporter || null,
                });
                this._markInitSegment(metrics, 'system_prompt_injection', stageStart);
            } else {
                metrics.segments.system_prompt_injection = 0;
            }

            this._finalizeInitMetrics(metrics, 'ok');
        } catch (e) {
            // 瘜典憭望???敺拍???霈?蝥?蝔摰?岫 init
            this.isInitialized = false;
            this._finalizeInitMetrics(metrics, 'error', e);
            throw e;
        }
    }

    /**
     * 撱箇??剔??賡望?摮誨?????餃??蝡??嚗?     * @param {{ golemId?: string, toolset?: string }} [options]
     * @returns {Promise<GolemBrain>}
     */
    async createEphemeralWorker(options = {}) {
        const requestedToolset = String(options.toolset || 'assistant').toLowerCase();
        const toolsetTools = this.toolsetManager.resolveToolsForScene(requestedToolset);
        if (!toolsetTools) {
            const scenes = Object.keys(SCENE_TOOLSETS).join(', ');
            throw new Error(`Unknown toolset "${requestedToolset}". Available scenes: ${scenes}`);
        }

        const workerId = options.golemId || `delegate_${Date.now().toString().slice(-6)}`;

        if (this._isApiBackend()) {
            return new GolemBrain({
                golemId: workerId,
                userDataDir: this.userDataDir,
                toolsetScene: requestedToolset,
                toolsetTools,
                disableHistoricalMemoryInjection: true,
                transportState: this._transportState
            });
        }

        await this._ensureBrowserHealth();
        if (!this.context || !this.isInitialized) await this.init();

        const workerPage = await this.context.newPage();
        return new GolemBrain({
            golemId: workerId,
            userDataDir: this.userDataDir,
            context: this.context,
            page: workerPage,
            sharedSessionWorker: true,
            toolsetScene: requestedToolset,
            toolsetTools,
            disableHistoricalMemoryInjection: true,
            transportState: this._transportState
        });
    }

    /**
     * ?憭扯鞈?嚗?隞???身?芷???page嚗????梁 context嚗?     * @param {{ closeContext?: boolean }} [options]
     */
    async dispose(options = {}) {
        const closeContext = typeof options.closeContext === 'boolean'
            ? options.closeContext
            : this._ownsBrowserContext;

        try {
            if (this.page && typeof this.page.isClosed === 'function' && !this.page.isClosed()) {
                await this.page.close().catch(() => {});
            }
        } catch (_) { }

        this.page = null;
        this.cdpSession = null;
        this.isInitialized = false;

        if (closeContext && this.context) {
            try {
                await this.context.close().catch(() => {});
            } catch (_) { }
            this.context = null;
        }
    }

    /**
     * 撱箇? Chrome DevTools Protocol ???
     */
    async setupCDP() {
        if (this.cdpSession) return;
        try {
            // Playwright CDP ????孵?
            this.cdpSession = await this.page.context().newCDPSession(this.page);
            await this.cdpSession.send('Network.enable');
            console.log("?? [CDP] 蝬脰楝蟡????撌脣遣蝡?(Neuro-Link Active)");
        } catch (e) {
            console.error("??[CDP] ???憭望?:", e.message);
        }
    }

    // ??[?啣?] ??閬死?單嚗?撠??UI ??璅∪? (?舀銝剛???Ｚ??脣?)
    async switchModel(targetMode) {
        const requested = String(targetMode || '').trim() || 'default';
        return `模型切換已由 API / 主機設定管理，目前不支援在網頁端切換 Gemini Web 模型。requested=${requested}`;
    }
    // ??? Private Methods ?????????????????????????????????????

    /** ?????嗅???憭望???蝝?*/
    async _initMemoryDriver() {
        try {
            await this.memoryDriver.init();
        } catch (e) {
            console.warn("?? [System] 閮撘?????SystemNativeDriver...");
            this.memoryDriver = new SystemNativeDriver();
            await this.memoryDriver.init();
        }
    }

    /**
     * ??memoryDriver ?????郊撌亙??蝝Ｗ???     * 雿輻???嗥頂蝯梁?? embedder嚗???頛璅∪???     * ?憛?憭望?銝蔣?蹂蜓瘚???     */
    async _syncToolVectorIndex() {
        if (this._toolVectorSyncPromise) {
            this._toolVectorSyncQueued = true;
            return this._toolVectorSyncPromise;
        }

        this._toolVectorSyncQueued = false;
        this._toolVectorSyncPromise = (async () => {
            try {
                if (toolsetManager && typeof toolsetManager.syncInstalledPackageSkills === 'function') {
                    toolsetManager.syncInstalledPackageSkills(this.userDataDir);
                }

                let enabledSkills = [];
                try {
                    const personaManager = require('../skills/core/persona');
                    const { resolveEnabledSkills } = require('../skills/skillsConfig');
                    const persona = personaManager.exists(this.userDataDir)
                        ? personaManager.get(this.userDataDir)
                        : {};
                    enabledSkills = Array.from(resolveEnabledSkills(process.env.OPTIONAL_SKILLS || '', persona.skills || []));
                } catch (e) {
                    console.warn(`[ToolVectorIndex] Skills 設定讀取失敗，改用預設索引: ${e.message}`);
                }

                await this.skillIndex.sync(enabledSkills);
                const skillEntries = await this.skillIndex.listSkillEntries();

                const embedder = this.memoryDriver && this.memoryDriver.embedder;
                if (!embedder || typeof embedder.embedQuery !== 'function') {
                    return {
                        success: true,
                        skipped: true,
                        indexed: skillEntries.length,
                        reason: 'embedding driver unavailable; sqlite skill index synced only'
                    };
                }

                if (!this.toolVectorIndex) {
                    this.toolVectorIndex = new ToolVectorIndex(this.userDataDir, embedder);
                    this.toolRouter.toolVectorIndex = this.toolVectorIndex;
                }

                const vectorItems = skillEntries.map((entry) => ({
                    id: entry.id,
                    kind: 'skill',
                    name: entry.name || entry.id,
                    description: entry.description || '',
                    triggers: [],
                }));

                await this.toolVectorIndex.upsertMany(vectorItems);
                await this.toolVectorIndex.pruneDeleted(vectorItems.map((item) => item.id));

                return {
                    success: true,
                    skipped: false,
                    indexed: vectorItems.length
                };
            } catch (e) {
                console.warn(`[ToolVectorIndex] Skills 索引同步失敗: ${e.message}`);
                return { success: false, error: e.message };
            } finally {
                this._toolVectorSyncPromise = null;
                if (this._toolVectorSyncQueued) {
                    this._toolVectorSyncQueued = false;
                    setTimeout(() => {
                        this._syncToolVectorIndex().catch((e) => {
                            console.warn(`[ToolVectorIndex] 佇列同步失敗: ${e.message}`);
                        });
                    }, 0);
                }
            }
        })();

        return this._toolVectorSyncPromise;
    }
    async _ensureBrowserHealth(forceRestart = false) {
        if (this._isApiBackend()) return;
        let isHealthy = !forceRestart;
        if (!forceRestart) {
            try {
                if (!this.context) return; // 撠??銝??箸?????sendMessage ??init() ??

                // 1. 瑼Ｘ??????            // Playwright 銝哨?憒? context.browser 摮嚗?瑼Ｘ???
            const browser = this.context.browser();
            if (browser && !browser.isConnected()) {
                console.warn("? [Brain] ?菜葫?啁汗?券???琿?嚗????摨?..");
                isHealthy = false;
            }

            // 2. 瑼Ｘ?瘣餅?(?脫迫閬?鋡急????? Crash)
            if (isHealthy && this.page) {
                try {
                    // ?瑁?銝??????隡堆??仿??Ｗ歇?????嚗迨???湧
                    await this.page.evaluate(() => 1);
                } catch (e) {
                    console.warn(`?? [Brain] ?菜葫?啣?舫??Ｙ?? (${e.message})嚗????唳?頛?摨?..`);
                    isHealthy = false;
                }
            }
        } catch (e) {
            isHealthy = false;
        }
        } // Close if (!forceRestart)

        if (!isHealthy) {
            if (!this._ownsBrowserContext) {
                throw new Error('Shared-session worker page is unhealthy; aborting restart to protect shared browser context.');
            }
            console.warn(`?往 [Brain] ?菜葫?啣仃????撘瑕?? (forceRestart=${forceRestart})嚗迤?典銵???蒂?????..`);
            // 皜??祕擃?(蝣箔?皜?銋暹楊嚗甇Ｘ???Lock)
            try {
                if (this.context) {
                    console.log("?? [Brain] 甇?撘瑕???汗??..");
                    await Promise.race([
                        this.context.close(),
                        new Promise((_, reject) => setTimeout(() => reject(new Error('CLOSE_TIMEOUT')), 5000))
                    ]).catch(e => console.warn(`?? [Brain] ???汗?刻???憭望?: ${e.message}`));
                }
            } catch (e) { }

            this.context = null;
            this.page = null;
            this.memoryPage = null;
            this.cdpSession = null;
            this.isInitialized = false;

            console.log("? [Brain] 皞??瑁??冽????(init)...");
            // ?????(forceReload = true)
            await this.init(true);
            console.log('[Brain] Browser recovery completed.');
        }
    }
    _linkDashboard(autonomy) {
        this.autonomyManager = autonomy || null;
    }

    async _injectSystemPrompt(forceReload = false, _opts = {}) {
        if (this._isApiBackend()) {
            this._baseSystemPrompt = buildStockHelperIdentitySystem();
            return;
        }
        if (forceReload || !this._baseSystemPrompt) {
            this._baseSystemPrompt = buildStockHelperIdentitySystem();
        }
    }

    _resolveChatRequest(prompt, options = {}) {
        const chatTurnPackage = options.chatTurnPackage && typeof options.chatTurnPackage === 'object'
            ? options.chatTurnPackage
            : null;
        const systemParts = [
            this._baseSystemPrompt,
            options.system,
            chatTurnPackage?.system,
        ].filter(Boolean);
        const mergedSystem = systemParts.join('\n\n');
        const messages = Array.isArray(chatTurnPackage?.messages)
            ? chatTurnPackage.messages
            : (Array.isArray(options.messages) ? options.messages : []);
        const userPrompt = chatTurnPackage?.userMessage
            ? String(chatTurnPackage.userMessage)
            : String(prompt || '');
        return {
            prompt: userPrompt,
            system: mergedSystem || undefined,
            messages,
            maxTokens: chatTurnPackage?.meta?.maxTokens || options.maxTokens,
        };
    }

    /**
     *
     * ??sendMessage() ?榆?堆?
     * - 銝蝙??ProtocolFormatter ?? payload嚗??LLM 頛詨 [GOLEM_ACTION]嚗?     * - 銝粥 NodeRouter ?
     * - ?蝝?銝莎?銝孛??NeuroShunter ?降閫??
     * - ??wiki.js ?芾?皜???銝血?瑼?     *
     * @param {string} prompt - 蝝?摮?蝷箄?
     * @returns {Promise<string>} LLM ??????
     */
    async _wikiChat(prompt, options = {}) {
        this.backend = ConfigManager.CONFIG.GOLEM_BACKEND || this.backend || 'ai-api';
        const chatRequest = this._resolveChatRequest(prompt, options);

        // API 敺垢嚗?亙?急?啣恥?嗥垢嚗??其?瘨??
        if (this._isApiBackend()) {
            if (this.backend === 'ai-api' || this.backend === 'gemini-api') {
                this.aiRoutingService = getAiRoutingService();
                const routed = await this.aiRoutingService.chat(chatRequest.prompt, {
                    ...options,
                    system: chatRequest.system,
                    messages: chatRequest.messages,
                    maxTokens: chatRequest.maxTokens,
                    userConfig: options.aiApiConfig && options.aiApiConfig.source === 'user'
                        ? options.aiApiConfig
                        : null,
                });
                this.lastAiRoutingMeta = routed.meta;
                return routed.text || '';
            }
            const client = this._ensureApiClient();
            const text = await this._withTransportLock(() => client.chat(chatRequest.prompt, {
                model: this._getApiBrainModel(),
                system: chatRequest.system,
                messages: chatRequest.messages,
                maxTokens: chatRequest.maxTokens,
            }));
            return text || '';
        }

        // Gemini Web 敺垢嚗蝙??buildEnvelope ?? prompt嚗?
        await this._ensureBrowserHealth();
        if (!this.context || !this.isInitialized) await this.init();
        const browserPrompt = chatRequest.system
            ? `${chatRequest.system}\n\n---\n\n${chatRequest.prompt}`
            : chatRequest.prompt;
        return this._withTransportLock(async () => {
            try { await this.page.bringToFront(); } catch (e) { }
            await this.setupCDP();

            const reqId    = ProtocolFormatter.generateReqId();
            const startTag = ProtocolFormatter.buildStartTag(reqId);
            const endTag   = ProtocolFormatter.buildEndTag(reqId);
            // buildEnvelope 霈?Gemini ?典??ㄐ?＊?詨? reqId嚗ageInteractor ??曉??
            const payload  = ProtocolFormatter.buildEnvelope(browserPrompt, reqId, {});

            const interactor = new PageInteractor(this.page, this.doctor);
            try {
                const result = await interactor.interact(
                    payload, this.selectors, false, startTag, endTag, 0, null, options
                );
                return typeof result === 'string' ? result : (result.text || '');
            } catch (e) {
                if (e.message && e.message.startsWith('SELECTOR_HEALED:')) {
                    const [, type, newSelector] = e.message.split(':');
                    this.selectors[type] = newSelector;
                    this.doctor.saveSelectors(this.selectors);
                    const result2 = await interactor.interact(
                        payload, this.selectors, false, startTag, endTag, 1, null, options
                    );
                    return typeof result2 === 'string' ? result2 : (result2.text || '');
                }
                throw e;
            }
        });
    }
    /**
     * ??儭?憯葬?桀??店?Ⅱ隤風?脰??荔??祇??寞?嚗?     * 靘?Dashboard ?銝餅芋撘蝙?刻??孛??     * @param {object} [opts] - TrajectoryCompressor ?賊?
     * @returns {Promise<{ compressed: boolean, savedChars: number }>}
     */
    async compressSession(opts = {}) {
        if (!this.chatLogManager || !this.chatLogManager._isInitialized) {
            return { compressed: false, savedChars: 0 };
        }
        return this.chatLogManager.compressCurrentSession(this, opts);
    }

    /**
     * ? [Phase 2] 靘策 AutonomyManager ??ConvoManager ?澆嚗?     * ???餈?閰曹蒂?芸??湔雿輻?芋??     * @param {string} recentConversation - 餈?撠店??
     * @returns {Promise<object>}
     */
    async profileUser(recentConversation) {
        if (!this.userProfile) return {};
        return this.userProfile.analyzeAndUpdate(this, recentConversation);
    }

    async _withTransportLock(taskFn) {
        const previous = this._transportState.queue || Promise.resolve();
        const run = previous.catch(() => {}).then(taskFn);
        this._transportState.queue = run.catch(() => {});
        return run;
    }

    async sendMessage(prompt, _unused = false, options = {}) {
        const text = await this._wikiChat(prompt, options);
        const result = {
            text,
            attachments: [],
        };
        Object.defineProperty(result, 'status', { value: 'ok', enumerable: false });
        Object.defineProperty(result, 'aiRoutingMeta', { value: this.lastAiRoutingMeta || null, enumerable: false });
        return result;
    }

    async recall(query, limit = 5) {
        if (!this.memoryDriver || typeof this.memoryDriver.recall !== 'function') {
            return [];
        }
        try {
            return await this.memoryDriver.recall(query, limit);
        } catch (error) {
            console.warn(`[Brain:${this.golemId}] recall failed: ${error.message}`);
            return [];
        }
    }

    _appendChatLog(entry) {
        if (!this.chatLogManager || typeof this.chatLogManager.append !== 'function') return;
        try {
            this.chatLogManager.append(entry);
        } catch (error) {
            console.warn(`[Brain:${this.golemId}] Failed to append chat log: ${error.message}`);
        }
    }

    /**
     * ? [Phase 2] 憭梯?撘?Prompt 瘜典?函?雿輻?敺菜?摮?     * @returns {string}
     */
    getInjectionProfile() {
        if (!this.userProfile) return '';
        return this.userProfile.buildInjectionPrompt();
    }
}

module.exports = GolemBrain;



