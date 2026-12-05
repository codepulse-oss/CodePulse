import { maskSecrets } from '../utils/platform.js';
import { PrivacyFirewall } from './privacy-firewall.js';
import type { ReviewMode } from '../types/review.js';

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
  privacyFirewall?: boolean;
  fallbackProvider?: Omit<AiProviderConfig, 'fallbackProvider'>;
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
  redactedItemsCount?: number;
  usedFallback?: boolean;
}

export interface ScanBudgetEstimate {
  filesCount: number;
  totalBytes: number;
  estimatedSliceCount: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedTotalTokens: number;
  estimatedCostUsd: number;
  isLocalFree: boolean;
  provider: AiProviderKind;
  model: string;
  fastModel?: string;
}

export const MODEL_PRICING_USD_PER_1M: Record<string, { input: number; output: number }> = {
  'gemini-2.5-pro': { input: 1.25, output: 10.0 },
  'gemini-2.5-flash': { input: 0.15, output: 0.6 },
  'gpt-4.1': { input: 2.0, output: 8.0 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'claude-sonnet-4-20250514': { input: 3.0, output: 15.0 },
  'claude-3-5-haiku-20241022': { input: 0.8, output: 4.0 },
  'anthropic/claude-sonnet-4': { input: 3.0, output: 15.0 },
  ollama: { input: 0, output: 0 }
};

export function resolveModelPricing(provider: AiProviderKind, model: string): { input: number; output: number } {
  if (provider === 'ollama' || /ollama|local|qwen|llama/i.test(model)) {
    return { input: 0, output: 0 };
  }
  const exact = MODEL_PRICING_USD_PER_1M[model];
  if (exact) return exact;
  const m = model.toLowerCase();
  if (m.includes('flash') || m.includes('mini') || m.includes('haiku')) {
    return { input: 0.25, output: 0.9 };
  }
  return { input: 2.0, output: 8.0 };
}

/**
 * Compute deterministic pre-flight token & cost dry-run estimate before running AI passes.
 */
export function estimateScanBudget(params: {
  filesCount: number;
  totalBytes: number;
  mode: ReviewMode;
  provider: AiProviderKind;
  model: string;
  fastModel?: string;
}): ScanBudgetEstimate {
  const { filesCount, totalBytes, mode, provider, model, fastModel } = params;
  const effectiveBytes = Math.min(totalBytes, Math.max(1024, filesCount * 4200));
  const sliceSize = mode === 'comprehensive' || mode === 'ultrareview' ? 4 : 6;
  const estimatedSliceCount = Math.max(1, Math.ceil(Math.max(1, filesCount) / sliceSize));

  const modeMultiplier =
    mode === 'fast'
      ? 0.45
      : mode === 'security' || mode === 'seo-geo'
        ? 0.75
        : mode === 'debate'
          ? 1.25
          : mode === 'adversarial' || mode === 'ultrareview'
            ? 1.75
            : mode === 'comprehensive'
              ? 2.1
              : 1.0;

  const baseTokens = Math.ceil(effectiveBytes / 3.8);
  const estimatedInputTokens = Math.round(baseTokens * modeMultiplier + estimatedSliceCount * 650);
  const estimatedOutputTokens = Math.round(estimatedSliceCount * 420 * (mode === 'fast' ? 0.6 : 1));
  const estimatedTotalTokens = estimatedInputTokens + estimatedOutputTokens;

  const isLocalFree = provider === 'ollama' || mode === 'fast';
  const rates = isLocalFree ? { input: 0, output: 0 } : resolveModelPricing(provider, model);
  const estimatedCostUsd = isLocalFree
    ? 0
    : Number(
        (
          (estimatedInputTokens / 1_000_000) * rates.input +
          (estimatedOutputTokens / 1_000_000) * rates.output
        ).toFixed(4)
      );

  return {
    filesCount,
    totalBytes,
    estimatedSliceCount,
    estimatedInputTokens,
    estimatedOutputTokens,
    estimatedTotalTokens,
    estimatedCostUsd,
    isLocalFree,
    provider,
    model,
    fastModel
  };
}

export class TokenBudgetExceededError extends Error {
  constructor(used: number, limit: number) {
    super(`Token budget exceeded: ${used} >= ${limit}`);
    this.name = 'TokenBudgetExceededError';
  }
}

export class TokenBudgeter {
  private usedTokens = 0;

  constructor(public maxTokensPerJob: number = 120_000) {}

  adjustDynamicJobBudget(dynamicMinBudget: number, explicitUserCap?: number): void {
    if (explicitUserCap && explicitUserCap > 0) {
      this.maxTokensPerJob = explicitUserCap;
      return;
    }
    this.maxTokensPerJob = Math.max(this.maxTokensPerJob, dynamicMinBudget);
  }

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

  let fallbackProvider = overrides.fallbackProvider;
  if (!fallbackProvider && process.env.CODEPULSE_FALLBACK_PROVIDER) {
    const fbKind = process.env.CODEPULSE_FALLBACK_PROVIDER as AiProviderKind;
    fallbackProvider = {
      provider: fbKind,
      model: process.env.CODEPULSE_FALLBACK_MODEL ?? defaultModels[fbKind],
      apiKey: process.env.CODEPULSE_FALLBACK_API_KEY,
      baseUrl: process.env.CODEPULSE_FALLBACK_BASE_URL,
      maxRetries: 2,
      privacyFirewall: overrides.privacyFirewall ?? process.env.CODEPULSE_PRIVACY_FIREWALL !== 'false'
    };
  }

  return {
    provider: envProvider,
    apiKey,
    model: overrides.model ?? process.env.CODEPULSE_AI_MODEL ?? defaultModels[envProvider],
    fastModel: overrides.fastModel ?? (process.env.CODEPULSE_AI_FAST_MODEL || undefined),
    baseUrl: overrides.baseUrl ?? process.env.CODEPULSE_AI_BASE_URL,
    maxRetries: overrides.maxRetries ?? Number(process.env.CODEPULSE_AI_MAX_RETRIES ?? 5),
    maxTokensPerJob: overrides.maxTokensPerJob ?? Number(process.env.CODEPULSE_MAX_TOKENS_PER_JOB ?? 120_000),
    privacyFirewall: overrides.privacyFirewall ?? process.env.CODEPULSE_PRIVACY_FIREWALL !== 'false',
    fallbackProvider,
    fetchImpl: overrides.fetchImpl
  };
}

export class ByokAiClient {
  private readonly fetchImpl: typeof fetch;
  public readonly firewall = new PrivacyFirewall();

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

  getFirewallStats() {
    return this.firewall.getSummary();
  }

  private sanitizePrompts(req: AiCompletionRequest): { system: string; user: string; redactedCount: number } {
    const fwEnabled = this.config.privacyFirewall !== false;
    if (!fwEnabled) {
      return {
        system: maskSecrets(req.systemPrompt),
        user: maskSecrets(req.userPrompt),
        redactedCount: 0
      };
    }
    const sysRes = this.firewall.redact(req.systemPrompt);
    const usrRes = this.firewall.redact(req.userPrompt);
    return {
      system: maskSecrets(sysRes.redacted),
      user: maskSecrets(usrRes.redacted),
      redactedCount: sysRes.entries.length + usrRes.entries.length
    };
  }

  async complete(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    if (!this.isConfigured()) {
      throw new Error(
        `AI provider "${this.config.provider}" has no API key configured. Set the corresponding API key in .env or Settings.`
      );
    }

    const { system: safeSystem, user: safeUser, redactedCount } = this.sanitizePrompts(req);
    const estimatedInput = TokenBudgeter.estimateTokens(safeSystem + safeUser);
    this.budgeter.assertCanAfford(estimatedInput);

    const model = req.useFastModel && this.config.fastModel ? this.config.fastModel : this.config.model;
    const sanitizedReq = { ...req, systemPrompt: safeSystem, userPrompt: safeUser };

    try {
      const response = await this.withRateLimitRetry(() =>
        this.dispatchRequest(this.config, sanitizedReq, model)
      );
      this.budgeter.recordUsage(response.totalTokens || estimatedInput + TokenBudgeter.estimateTokens(response.text));
      return { ...response, redactedItemsCount: redactedCount, usedFallback: false };
    } catch (primaryErr) {
      const status = (primaryErr as { status?: number })?.status;
      const shouldFailover =
        Boolean(this.config.fallbackProvider) &&
        (status === 429 || status === 502 || status === 503 || status === 504 || status === undefined);

      if (!shouldFailover || !this.config.fallbackProvider) {
        throw primaryErr;
      }

      const fb = this.config.fallbackProvider;
      const fbModel = req.useFastModel && fb.fastModel ? fb.fastModel : fb.model;
      const fbRes = await this.dispatchRequest(fb, sanitizedReq, fbModel);
      this.budgeter.recordUsage(fbRes.totalTokens || estimatedInput + TokenBudgeter.estimateTokens(fbRes.text));
      return { ...fbRes, redactedItemsCount: redactedCount, usedFallback: true };
    }
  }

  /**
   * Stream LLM completion chunks over SSE-friendly callback; falls back cleanly to single-chunk `complete()`
   * when provider streaming or mocked fetch returns standard JSON.
   */
  async completeStream(req: AiCompletionRequest, onChunk: (chunk: string) => void): Promise<AiCompletionResponse> {
    if (!this.isConfigured()) {
      throw new Error(`AI provider "${this.config.provider}" is not configured.`);
    }

    const { system: safeSystem, user: safeUser, redactedCount } = this.sanitizePrompts(req);
    const estimatedInput = TokenBudgeter.estimateTokens(safeSystem + safeUser);
    this.budgeter.assertCanAfford(estimatedInput);
    const model = req.useFastModel && this.config.fastModel ? this.config.fastModel : this.config.model;
    const sanitizedReq = { ...req, systemPrompt: safeSystem, userPrompt: safeUser };

    if (
      this.config.provider === 'openai' ||
      this.config.provider === 'openrouter' ||
      this.config.provider === 'ollama' ||
      this.config.provider === 'openai-compatible'
    ) {
      try {
        const res = await this.streamOpenAiCompatible(this.config, sanitizedReq, model, onChunk);
        this.budgeter.recordUsage(res.totalTokens);
        return { ...res, redactedItemsCount: redactedCount, usedFallback: false };
      } catch {
        // Fallback smoothly to buffered completion
      }
    }

    const full = await this.complete(req);
    if (full.text) {
      const step = Math.max(24, Math.ceil(full.text.length / 8));
      for (let i = 0; i < full.text.length; i += step) {
        onChunk(full.text.slice(i, i + step));
      }
    }
    return full;
  }

  private async streamOpenAiCompatible(
    cfg: AiProviderConfig,
    req: AiCompletionRequest,
    model: string,
    onChunk: (chunk: string) => void
  ): Promise<AiCompletionResponse> {
    const defaultBases: Record<string, string> = {
      openai: 'https://api.openai.com/v1',
      openrouter: 'https://openrouter.ai/api/v1',
      ollama: 'http://localhost:11434/v1',
      'openai-compatible': 'http://localhost:11434/v1'
    };
    const base = (cfg.baseUrl ?? defaultBases[cfg.provider] ?? 'https://api.openai.com/v1').replace(/\/$/, '');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

    const res = await this.fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        stream: true,
        temperature: req.temperature ?? 0.2,
        max_tokens: req.maxOutputTokens ?? 4096,
        messages: [
          { role: 'system', content: req.systemPrompt },
          { role: 'user', content: req.userPrompt }
        ]
      })
    });
    if (!res.ok) await this.handleErrorResponse(res, cfg.provider);

    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('text/event-stream') || !res.body) {
      const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = json.choices?.[0]?.message?.content ?? '';
      if (text) onChunk(text);
      const pTok = TokenBudgeter.estimateTokens(req.systemPrompt + req.userPrompt);
      const cTok = TokenBudgeter.estimateTokens(text);
      return { text, promptTokens: pTok, completionTokens: cTok, totalTokens: pTok + cTok, model, provider: cfg.provider };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as { choices?: Array<{ delta?: { content?: string } }> };
          const delta = parsed.choices?.[0]?.delta?.content ?? '';
          if (delta) {
            fullText += delta;
            onChunk(delta);
          }
        } catch {
          // ignore malformed SSE fragment
        }
      }
    }
    const pTok = TokenBudgeter.estimateTokens(req.systemPrompt + req.userPrompt);
    const cTok = TokenBudgeter.estimateTokens(fullText);
    return { text: fullText, promptTokens: pTok, completionTokens: cTok, totalTokens: pTok + cTok, model, provider: cfg.provider };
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

  private async dispatchRequest(cfg: AiProviderConfig, req: AiCompletionRequest, model: string): Promise<AiCompletionResponse> {
    switch (cfg.provider) {
      case 'gemini':
        return this.callGemini(cfg, req, model);
      case 'anthropic':
        return this.callAnthropic(cfg, req, model);
      case 'openai':
      case 'openrouter':
      case 'ollama':
      case 'openai-compatible':
        return this.callOpenAiCompatible(cfg, req, model);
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

  private async callGemini(cfg: AiProviderConfig, req: AiCompletionRequest, model: string): Promise<AiCompletionResponse> {
    const base = (cfg.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
    const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey ?? '')}`;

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

  private async callAnthropic(cfg: AiProviderConfig, req: AiCompletionRequest, model: string): Promise<AiCompletionResponse> {
    const base = (cfg.baseUrl ?? 'https://api.anthropic.com/v1').replace(/\/$/, '');
    const res = await this.fetchImpl(`${base}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.apiKey ?? '',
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

  private async callOpenAiCompatible(cfg: AiProviderConfig, req: AiCompletionRequest, model: string): Promise<AiCompletionResponse> {
    const defaultBases: Record<string, string> = {
      openai: 'https://api.openai.com/v1',
      openrouter: 'https://openrouter.ai/api/v1',
      ollama: 'http://localhost:11434/v1',
      'openai-compatible': 'http://localhost:11434/v1'
    };
    const base = (cfg.baseUrl ?? defaultBases[cfg.provider] ?? 'https://api.openai.com/v1').replace(/\/$/, '');

    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (cfg.apiKey) {
      headers.Authorization = `Bearer ${cfg.apiKey}`;
    }

    const res = await this.fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature: req.temperature ?? 0.15,
        max_tokens: req.maxOutputTokens ?? 8192,
        ...(req.jsonMode && cfg.provider !== 'ollama' ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          { role: 'system', content: req.systemPrompt },
          { role: 'user', content: req.userPrompt }
        ]
      })
    });
    if (!res.ok) await this.handleErrorResponse(res, cfg.provider);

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
      provider: cfg.provider
    };
  }
}
