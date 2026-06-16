const { CONFIG, cleanEnv } = require('../config');
const Introspection = require('../services/Introspection');

class HelpManager {
    static async getManual() {
        const source = await Introspection.readSelf();
        const routerPattern = /text\.(?:startsWith|match)\(['"]\/?([a-zA-Z0-9_|]+)['"]\)/g;
        const foundCmds = new Set(['help', 'menu', 'stocks', 'stock', 'dashboard', 'new']);
        let match;
        while ((match = routerPattern.exec(source)) !== null) {
            foundCmds.add(match[1].replace(/\|/g, '/').replace(/[\^()]/g, ''));
        }

        let skillList = '尚未同步技能';
        try {
            const SkillIndexManager = require('./SkillIndexManager');
            const index = new SkillIndexManager();
            const allSkills = await index.listAllSkills();
            await index.close();
            if (allSkills.length > 0) {
                skillList = allSkills.map((skill) => skill.id).join(', ');
            }
        } catch (_) {
            // Help output should still work if the skill index is unavailable.
        }

        const model =
            process.env.GOLEM_OLLAMA_BRAIN_MODEL ||
            process.env.GOLEM_LMSTUDIO_BRAIN_MODEL ||
            process.env.GEMINI_API_MODEL ||
            'default';

        return [
            '📈 **Stock Helper 股票智慧助理**',
            '---------------------------',
            '**用途**：股票觀察、關注清單分析、市場新聞整理、技術指標摘要與一般問答。',
            `**AI 後端**：${CONFIG.GOLEM_BACKEND || 'local'} / ${cleanEnv(model, true)}`,
            `**記憶模式**：${cleanEnv(process.env.GOLEM_MEMORY_MODE || 'local', true)}`,
            `**連線狀態**：Discord(${CONFIG.DC_TOKEN ? '已啟用' : '未啟用'})`,
            '',
            '**常用指令**',
            '`/help` 或 `/menu`：顯示這份說明',
            '`/stocks 2330 NVDA`：整理股票分析上下文',
            '`/stock`：股票分析別名',
            '`/dashboard`：顯示控制台網址（管理員）',
            '`/new`：重整目前對話狀態（管理員）',
            '',
            '**目前可用系統指令**',
            Array.from(foundCmds).map((cmd) => `• \`/${cmd}\``).join('\n'),
            '',
            '**已同步能力**',
            skillList,
        ].join('\n');
    }
}

module.exports = HelpManager;
