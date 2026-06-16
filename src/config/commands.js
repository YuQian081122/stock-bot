// src/config/commands.js
// Shared command metadata for bot help text and dashboard command lists.
module.exports = [
    { command: '/help', description: 'Show Stock Helper help, commands, and current service status.' },
    { command: '/menu', description: 'Show the same command menu as /help.' },
    { command: '/stocks', description: 'Open or summarize stock watchlist analysis. Example: /stocks TSM NVDA 2330.' },
    { command: '/stock', description: 'Alias for /stocks.' },
    { command: '/stockboard', description: 'Open the stock dashboard workflow.' },
    { command: '/stock-dashboard', description: 'Alias for the stock dashboard workflow.' },
    { command: '/crypto', description: 'Open crypto analysis commands and dashboard support.' },
    { command: '/cryptos', description: 'Analyze crypto watchlist symbols such as BTC-USDT, ETH-USDC, or SOL-USDT.' },
    { command: '/cryptoboard', description: 'Open the crypto dashboard workflow.' },
    { command: '/dashboard', description: 'Show local and public dashboard URLs.' },
    { command: '/new', description: 'Start a fresh chat window while keeping saved memory.' },
    { command: '/new_memory', description: 'Reset the active memory database and start clean.' },
    {
        command: '/model',
        description: 'Switch or inspect the active AI model profile.',
        options: [
            { name: 'flash-lite', description: 'Fast and lightweight mode.' },
            { name: 'flash', description: 'Balanced mode.' },
            { name: 'pro', description: 'Higher quality reasoning mode.' }
        ]
    },
    {
        command: '/level',
        description: 'Set automation safety level from 0 to 4.',
        options: [
            { name: '0', description: 'Lockdown: manual approval only.' },
            { name: '1', description: 'Guided: conservative automation.' },
            { name: '2', description: 'Balanced: normal assisted automation.' },
            { name: '3', description: 'Autopilot: broader automation.' },
            { name: '4', description: 'Silent: minimal prompts for approved flows.' }
        ]
    },
    { command: '/enable_silent', description: 'Enable silent automation mode for an allowed target.' },
    { command: '/disable_silent', description: 'Disable silent automation mode.' },
    { command: '/enable_observer', description: 'Enable observer mode for a target.' },
    { command: '/disable_observer', description: 'Disable observer mode.' },
    { command: '/learn', description: 'Teach Stock Helper a reusable fact, preference, or workflow note.' },
    { command: '/skills', description: 'List installed skills and available capabilities.' },
    { command: '/install', description: 'Install a local skill or MCP configuration.' },
    { command: '/export', description: 'Export a reusable skill package.' },
    { command: '/wiki', description: 'Read, save, search, or lint local wiki notes.' },
    { command: '/compress', description: 'Compress current conversation memory into a summary.' },
    { command: '/refine', description: 'Refine a prompt, task, or implementation request.' },
    { command: '/project', description: 'Scan, inject, or run project-aware development workflows.' },
    { command: '/search', description: 'Search saved memory or project context.' },
    { command: '/toolset', description: 'Inspect or switch available toolsets.' },
    { command: '/profile', description: 'Show or analyze the active user profile used by Stock Helper.' },
    { command: '/api', description: 'Manage the OpenAI-compatible local API server.' },
    { command: '/feedback', description: 'Record good or bad response feedback.' },
    {
        command: '/rpg',
        description: 'Start or manage the built-in text RPG mode.',
        options: [
            { name: 'start', description: 'Start an RPG session.' },
            { name: 'stop', description: 'Stop the RPG session.' },
            { name: 'status', description: 'Show RPG state and membership usage.' },
            { name: 'bind', description: 'Link Telegram or Discord membership state.' },
            { name: 'tier <userId> <tier>', description: 'Admin: set visitor, general, or sponsor tier.' }
        ]
    },
    { command: '/patch', description: 'Review or apply a proposed code patch.' },
    { command: '/update', description: 'Update the local project runtime.' },
    { command: '/reset', description: 'Reset runtime state or restore a clean flow.' },
    { command: '/callme', description: 'Set the name Stock Helper should use for you.' },
    { command: '/sos', description: 'Run emergency browser/session recovery helpers.' },
    { command: '/donate', description: 'Show project support information.' },
    { command: '/support', description: 'Alias for /donate.' },
    { command: '/@Gmail', description: 'Read or summarize Gmail context when connected.' },
    { command: '/@Google Calendar', description: 'Read or create Google Calendar context when connected.' },
    { command: '/@YouTube', description: 'Search or summarize YouTube content.' },
    { command: '/@YouTube Music', description: 'Search YouTube Music content.' },
    { command: '/@Google Maps', description: 'Look up places, routes, or map context.' },
    { command: '/@Workspace', description: 'Use connected workspace files and context.' },
    { command: '/@Spotify', description: 'Search Spotify music context.' }
];
