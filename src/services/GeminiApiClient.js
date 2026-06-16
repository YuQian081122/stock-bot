class GeminiApiClient {
    constructor(options = {}) {
        this.apiKey = String(options.apiKey || process.env.GEMINI_API_KEYS || '').split(',')[0].trim();
        this.model = String(options.model || process.env.GEMINI_API_MODEL || 'gemini-2.5-flash').trim();
        this.timeoutMs = Math.max(1000, Number(options.timeoutMs || process.env.GEMINI_API_TIMEOUT_MS || 60000));
        this.baseUrl = String(options.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    }

    async chat(prompt, options = {}) {
        if (!this.apiKey) throw new Error('Gemini API Key is not configured.');
        const model = String(options.model || this.model || 'gemini-2.5-flash').trim();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        const url = `${this.baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
        const body = {
            contents: [
                {
                    role: 'user',
                    parts: [{ text: String(prompt || '') }],
                },
            ],
            generationConfig: {
                temperature: Number.isFinite(Number(options.temperature)) ? Number(options.temperature) : 0.4,
            },
        };

        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: controller.signal,
            });

            if (!response.ok) {
                const text = await response.text();
                let message = `Gemini API request failed (${response.status})`;
                try {
                    const payload = JSON.parse(text);
                    message = payload?.error?.message || message;
                } catch {
                    if (text) message = text.slice(0, 300);
                }
                throw new Error(message);
            }

            const payload = await response.json();
            const text = payload?.candidates?.[0]?.content?.parts
                ?.map((part) => part?.text || '')
                .join('')
                .trim();
            if (!text) throw new Error('Gemini API returned an empty response');
            return text;
        } catch (error) {
            if (error?.name === 'AbortError') {
                throw new Error(`Gemini API request timeout after ${this.timeoutMs}ms`);
            }
            throw error;
        } finally {
            clearTimeout(timer);
        }
    }
}

module.exports = GeminiApiClient;
