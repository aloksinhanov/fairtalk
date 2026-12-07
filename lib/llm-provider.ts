export type PromptStage =
  | 'state_update'
  | 'should_speak'
  | 'select_action'
  | 'generate_utterance';

export interface LLMRequest {
  stage: PromptStage;
  system: string;
  user: string;
  temperature?: number;
}

export interface LLMClient {
  completeJSON(request: LLMRequest): Promise<string>;
}

export interface OpenAICompatibleConfig {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
}

export class LLMProviderError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'LLMProviderError';
    this.status = status;
  }
}

/**
 * Isolated OpenAI-compatible HTTP client using standard Web fetch.
 * Swap or wrap this class to integrate a different LLM provider without touching engine logic.
 */
export class OpenAICompatibleLLMClient implements LLMClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(config: OpenAICompatibleConfig) {
    if (!config.apiKey || config.apiKey.trim().length === 0) {
      throw new LLMProviderError('Missing LLM API key');
    }
    this.apiKey = config.apiKey.trim();
    this.baseUrl = (config.baseUrl ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
    this.model = config.model ?? 'gpt-4o-mini';
    this.timeoutMs = config.timeoutMs ?? 20_000;
  }

  async completeJSON(request: LLMRequest): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          temperature: request.temperature ?? 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.user },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new LLMProviderError(
          `LLM API request failed with HTTP ${response.status}: ${body.slice(0, 300)}`,
          response.status,
        );
      }

      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: unknown } }>;
      };
      const content = payload.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || content.trim().length === 0) {
        throw new LLMProviderError('LLM API returned empty message content');
      }
      return content;
    } catch (err) {
      if (err instanceof LLMProviderError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new LLMProviderError(`LLM API request timed out after ${this.timeoutMs}ms`);
      }
      const message = err instanceof Error ? err.message : String(err);
      throw new LLMProviderError(`LLM API network error: ${message}`);
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createLLMClientFromEnv(): LLMClient {
  const apiKey = process.env.FAIRTALK_LLM_API_KEY ?? process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new LLMProviderError(
      'No LLM API key configured. Set FAIRTALK_LLM_API_KEY or OPENAI_API_KEY, or inject a mock LLMClient.',
    );
  }
  return new OpenAICompatibleLLMClient({
    apiKey,
    baseUrl: process.env.FAIRTALK_LLM_BASE_URL ?? process.env.OPENAI_BASE_URL,
    model: process.env.FAIRTALK_LLM_MODEL ?? process.env.OPENAI_MODEL,
  });
}
