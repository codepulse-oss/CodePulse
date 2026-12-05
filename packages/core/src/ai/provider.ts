import { maskSecrets } from '../utils/platform.js';

export type AiProviderKind =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'ollama'
  | 'openai-compatible';

export interface AiProviderConfig {
  provider: AiProviderKind;
  apiKey?: string;
  model: string;
  fastModel?: string;
  baseUrl?: string;
  maxRetries?: number;
  maxTokensPerJob?: number;
  fetchImpl?: typeof fetch;
}

export interface AiCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxOutputTokens?: number;
  jsonMode?: boolean;
  useFastModel?: boolean;
}

export interface AiCompletionResponse {
  text: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  model: string;
  provider: AiProviderKind;
}

export class TokenBudgetExceededError extends Error {
  constructor(used: number, limit: number) {
    super(`Token budget exceeded: ${used} >= ${limit}`);
    this.name = 'TokenBudgetExceededError';
  }
}

export class TokenBudgeter {
  private usedTokens = 0;

  constructor(public readonly maxTokensPerJob: number = 120_000) {}

  static estimateTokens(text: string): number {
    if (!text) return 0;
    return Math.ceil(text.length / 3.8);
  }

  getUsedTokens(): number {
    return this.usedTokens;
  }

  getRemainingTokens(): number {
    return Math.max(0, this.maxTokensPerJob - this.usedTokens);
  }

  canAfford(estimatedTokens: number): boolean {
    return this.usedTokens + estimatedTokens <= this.maxTokensPerJob;
  }

  assertCanAfford(estimatedTokens: number): void {
    if (!this.canAfford(estimatedTokens)) {
      throw new TokenBudgetExceededError(this.usedTokens + estimatedTokens, this.maxTokensPerJob);
    }
  }

  recordUsage(tokens: number): void {
    this.usedTokens += Math.max(0, tokens);
  }

  estimateCostUsd(model: string): number {
    // Conservative blended estimate ($/1M tokens) for telemetry display
    const m = model.toLowerCase();
    const ratePerMillion = m.includes('flash') || m.includes('mini') || m.includes('haiku')
      ? 0.35
      : m.includes('ollama') || m.includes('local')
        ? 0
        : 3.0;
    return Number(((this.usedTokens / 1_000_000) * ratePerMillion).toFixed(6));
  }
}

export function resolveAiConfigFromEnv(overrides: Partial<AiProviderConfig> = {}): AiProviderConfig {
  const envProvider = (overrides.provider ?? process.env.CODEPULSE_AI_PROVIDER ?? 'gemini') as AiProviderKind;

  let apiKey = overrides.apiKey;
  if (!apiKey) {
    switch (envProvider) {
      case 'gemini':
        apiKey = process.env.GEMINI_API_KEY || process.env.CODEPULSE_AI_API_KEY;
        break;
      case 'openai':
        apiKey = process.env.OPENAI_API_KEY || process.env.CODEPULSE_AI_API_KEY;
        break;
      case 'anthropic':
        apiKey = process.env.ANTHROPIC_API_KEY || process.env.CODEPULSE_AI_API_KEY;
        break;
      case 'openrouter':
        apiKey = process.env.OPENROUTER_API_KEY || process.env.CODEPULSE_AI_API_KEY;
        break;
      case 'ollama':
      case 'openai-compatible':
        apiKey = process.env.CODEPULSE_AI_API_KEY || process.env.OPENAI_API_KEY || 'ollama';
        break;
    }
  }

  const defaultModels: Record<AiProviderKind, string> = {
    gemini: 'gemini-2.5-pro',
    openai: 'gpt-4.1',
    anthropic: 'claude-sonnet-4-20250514',
    openrouter: 'anthropic/claude-sonnet-4',
    ollama: 'qwen2.5-coder:14b',
    'openai-compatible': 'gpt-4o-mini'
  };

  return {
    provider: envProvider,
    apiKey,
    model: overrides.model ?? process.env.CODEPULSE_AI_MODEL ?? defaultModels[envProvider],
    fastModel: overrides.fastModel ?? (process.env.CODEPULSE_AI_FAST_MODEL || undefined),
    baseUrl: overrides.baseUrl ?? process.env.CODEPULSE_AI_BASE_URL,
    maxRetries: overrides.maxRetries ?? Number(process.env.CODEPULSE_AI_MAX_RETRIES ?? 5),
    maxTokensPerJob: overrides.maxTokensPerJob ?? Number(process.env.CODEPULSE_MAX_TOKENS_PER_JOB ?? 120_000),
    fetchImpl: overrides.fetchImpl
  };
}

export class ByokAiClient {
  private readonly fetchImpl: typeof fetch;

  constructor(
    public readonly config: AiProviderConfig,
    public readonly budgeter: TokenBudgeter = new TokenBudgeter(config.maxTokensPerJob ?? 120_000)
  ) {
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
  }

  isConfigured(): boolean {
    if (this.config.provider === 'ollama') return true;
    return Boolean(this.config.apiKey && this.config.apiKey.trim().length > 0);
  }

  async complete(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    if (!this.isConfigured()) {
      throw new Error(
        `AI provider "${this.config.provider}" has no API key configured. Set the corresponding API key in .env or Settings.`
      );
    }

    const safeSystem = maskSecrets(req.systemPrompt);
    const safeUser = maskSecrets(req.userPrompt);
    const estimatedInput = TokenBudgeter.estimateTokens(safeSystem + safeUser);
    this.budgeter.assertCanAfford(estimatedInput);

    const model = req.useFastModel && this.config.fastModel ? this.config.fastModel : this.config.model;
    const response = await this.withRateLimitRetry(() =>
      this.dispatchRequest({ ...req, systemPrompt: safeSystem, userPrompt: safeUser }, model)
    );

    this.budgeter.recordUsage(response.totalTokens || estimatedInput + TokenBudgeter.estimateTokens(response.text));
    return response;
  }

  private async withRateLimitRetry<T>(fn: () => Promise<T>): Promise<T> {
    const maxRetries = Math.max(0, this.config.maxRetries ?? 5);
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        const status = (err as { status?: number })?.status;
        const retryAfterMs = (err as { retryAfterMs?: number })?.retryAfterMs;
        const isRetryable = status === 429 || status === 502 || status === 503 || status === 504;
        if (!isRetryable || attempt === maxRetries) {
          throw err;
        }
        const baseDelay = retryAfterMs ?? Math.min(30_000, 500 * Math.pow(2, attempt));
        const jitter = Math.floor(Math.random() * 250);
        await new Promise((r) => setTimeout(r, baseDelay + jitter));
      }
    }
    throw lastError;
  }

  private async dispatchRequest(req: AiCompletionRequest, model: string): Promise<AiCompletionResponse> {
    switch (this.config.provider) {
      case 'gemini':
        return this.callGemini(req, model);
      case 'anthropic':
        return this.callAnthropic(req, model);
      case 'openai':
      case 'openrouter':
      case 'ollama':
      case 'openai-compatible':
        return this.callOpenAiCompatible(req, model);
    }
  }

  private async handleErrorResponse(res: Response, provider: string): Promise<never> {
    const retryHeader = res.headers.get('retry-after');
    const retryAfterMs = retryHeader && /^\d+$/.test(retryHeader) ? Number(retryHeader) * 1000 : undefined;
    const bodyText = maskSecrets(await res.text().catch(() => ''));
    const err = new Error(`${provider} API error (${res.status}): ${bodyText.slice(0, 400)}`) as Error & {
      status?: number;
      retryAfterMs?: number;
    };
    err.status = res.status;
    err.retryAfterMs = retryAfterMs;
    throw err;
  }

  private async callGemini(req: AiCompletionRequest, model: string): Promise<AiCompletionResponse> {
    const base = (this.config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
    const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(this.config.apiKey ?? '')}`;

    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: req.systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
      generationConfig: {
        temperature: req.temperature ?? 0.15,
        maxOutputTokens: req.maxOutputTokens ?? 8192,
        ...(req.jsonMode ? { responseMimeType: 'application/json' } : {})
      }
    };

    const res = await this.fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) await this.handleErrorResponse(res, 'Gemini');

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
    };
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    const promptTokens = json.usageMetadata?.promptTokenCount ?? TokenBudgeter.estimateTokens(req.systemPrompt + req.userPrompt);
    const completionTokens = json.usageMetadata?.candidatesTokenCount ?? TokenBudgeter.estimateTokens(text);

    return {
      text,
      promptTokens,
      completionTokens,
      totalTokens: json.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens,
      model,
      provider: 'gemini'
    };
  }

  private async callAnthropic(req: AiCompletionRequest, model: string): Promise<AiCompletionResponse> {
    const base = (this.config.baseUrl ?? 'https://api.anthropic.com/v1').replace(/\/$/, '');
    const res = await this.fetchImpl(`${base}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.config.apiKey ?? '',
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model,
        system: req.systemPrompt,
        max_tokens: req.maxOutputTokens ?? 8192,
        temperature: req.temperature ?? 0.15,
        messages: [{ role: 'user', content: req.userPrompt }]
      })
    });
    if (!res.ok) await this.handleErrorResponse(res, 'Anthropic');

    const json = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = json.content?.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('') ?? '';
    const promptTokens = json.usage?.input_tokens ?? TokenBudgeter.estimateTokens(req.systemPrompt + req.userPrompt);
    const completionTokens = json.usage?.output_tokens ?? TokenBudgeter.estimateTokens(text);

    return {
      text,
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      model,
      provider: 'anthropic'
    };
  }

  private async callOpenAiCompatible(req: AiCompletionRequest, model: string): Promise<AiCompletionResponse> {
    const defaultBases: Record<string, string> = {
      openai: 'https://api.openai.com/v1',
      openrouter: 'https://openrouter.ai/api/v1',
      ollama: 'http://localhost:11434/v1',
      'openai-compatible': 'http://localhost:11434/v1'
    };
    const base = (this.config.baseUrl ?? defaultBases[this.config.provider] ?? 'https://api.openai.com/v1').replace(/\/$/, '');

    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (this.config.apiKey) {
      headers.Authorization = `Bearer ${this.config.apiKey}`;
    }

    const res = await this.fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature: req.temperature ?? 0.15,
        max_tokens: req.maxOutputTokens ?? 8192,
        ...(req.jsonMode && this.config.provider !== 'ollama' ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          { role: 'system', content: req.systemPrompt },
          { role: 'user', content: req.userPrompt }
        ]
      })
    });
    if (!res.ok) await this.handleErrorResponse(res, this.config.provider);

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const text = json.choices?.[0]?.message?.content ?? '';
    const promptTokens = json.usage?.prompt_tokens ?? TokenBudgeter.estimateTokens(req.systemPrompt + req.userPrompt);
    const completionTokens = json.usage?.completion_tokens ?? TokenBudgeter.estimateTokens(text);

    return {
      text,
      promptTokens,
      completionTokens,
      totalTokens: json.usage?.total_tokens ?? promptTokens + completionTokens,
      model,
      provider: this.config.provider
    };
  }
}
