import type { Config } from '../config';

/**
 * One small client for every LLM call. Groq first, Gemini if Groq fails or
 * times out; both speak the OpenAI chat-completions format. Returns null when
 * no provider answers in time, so every caller must have a non-AI fallback.
 */
export interface LlmRequest {
  system: string;
  user: string;
  tier: 'fast' | 'smart';
  /** Total time budget across providers. */
  timeoutMs: number;
  json?: boolean;
  maxTokens?: number;
}

export interface Llm {
  readonly enabled: boolean;
  complete(req: LlmRequest): Promise<string | null>;
}

interface Provider {
  name: string;
  url: string;
  key: string;
  model: (tier: LlmRequest['tier']) => string;
}

export function createLlm(config: Config, fetchImpl: typeof fetch = fetch): Llm {
  const providers: Provider[] = [];
  if (config.GROQ_API_KEY) {
    providers.push({
      name: 'groq',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      key: config.GROQ_API_KEY,
      model: (tier) => (tier === 'fast' ? config.GROQ_MODEL_FAST : config.GROQ_MODEL_SMART),
    });
  }
  if (config.GEMINI_API_KEY) {
    providers.push({
      name: 'gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      key: config.GEMINI_API_KEY,
      model: () => config.GEMINI_MODEL,
    });
  }

  return {
    enabled: providers.length > 0,
    async complete(req) {
      const deadline = Date.now() + req.timeoutMs;
      for (const p of providers) {
        const remaining = deadline - Date.now();
        if (remaining < 100) break;
        try {
          const res = await fetchImpl(p.url, {
            method: 'POST',
            headers: { authorization: `Bearer ${p.key}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              model: p.model(req.tier),
              temperature: 0.2,
              max_tokens: req.maxTokens ?? 200,
              messages: [
                { role: 'system', content: req.system },
                { role: 'user', content: req.user },
              ],
              ...(req.json ? { response_format: { type: 'json_object' } } : {}),
            }),
            signal: AbortSignal.timeout(remaining),
          });
          if (!res.ok) continue;
          const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
          const text = data.choices?.[0]?.message?.content?.trim();
          if (text) return text;
        } catch {
          // Timeout or network error: try the next provider.
        }
      }
      return null;
    },
  };
}

/** Parses a JSON object from model output, tolerating code fences. Null if it isn't one. */
export function parseJsonObject(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
