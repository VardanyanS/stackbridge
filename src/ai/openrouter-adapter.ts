import { z } from 'zod';
import { ALLOWED_OPENROUTER_MODEL } from '../config/env.js';

export const OPENROUTER_CHAT_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const MAX_COMBINED_PROMPT_CHARS = 18000;

export type AdvisorFailureReason =
  | 'missing_api_key'
  | 'paid_model_rejected'
  | 'rate_limited'
  | 'auth_failed'
  | 'insufficient_credits'
  | 'provider_error'
  | 'timeout'
  | 'network_error'
  | 'empty_response'
  | 'truncated_response'
  | 'malformed_json'
  | 'invalid_schema';

export interface OpenRouterTokenUsage {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  reasoningTokens: number | null;
}

export interface OpenRouterDiagnostics {
  durationMs: number;
  modelReturned: string | null;
  finishReason: string | null;
  failureCategory: AdvisorFailureReason | null;
  usage: OpenRouterTokenUsage | null;
}

export interface AdvisorLlmRequest {
  systemPrompt: string;
  userPrompt: string;
  jsonSchema: Record<string, unknown>;
  schemaName: string;
}

export interface AdvisorLlmSuccess {
  ok: true;
  rawContent: string;
  modelUsed: string;
  finishReason: string | null;
  diagnostics: OpenRouterDiagnostics;
}

export interface AdvisorLlmFailure {
  ok: false;
  reason: AdvisorFailureReason;
  userMessage: string;
  diagnostics: OpenRouterDiagnostics;
}

export type AdvisorLlmResult = AdvisorLlmSuccess | AdvisorLlmFailure;

export interface LlmProviderAdapter {
  readonly isConfigured: boolean;
  generateStructuredAdvice(request: AdvisorLlmRequest): Promise<AdvisorLlmResult>;
}

const OpenRouterChoiceSchema = z.object({
  finish_reason: z.string().nullable().optional(),
  message: z
    .object({
      content: z.string().nullable().optional()
    })
    .optional()
});

const OpenRouterUsageSchema = z
  .object({
    prompt_tokens: z.number().int().nonnegative().optional(),
    completion_tokens: z.number().int().nonnegative().optional(),
    total_tokens: z.number().int().nonnegative().optional(),
    completion_tokens_details: z
      .object({
        reasoning_tokens: z.number().int().nonnegative().optional()
      })
      .optional()
  })
  .optional();

const OpenRouterResponseSchema = z.object({
  model: z.string().optional(),
  choices: z.array(OpenRouterChoiceSchema).min(1),
  usage: OpenRouterUsageSchema
});

export interface OpenRouterAdapterOptions {
  apiKey: string | null;
  model?: string;
  timeoutMs?: number;
  maxTokens?: number;
  fetchImpl?: typeof fetch;
  onDiagnostic?: (diagnostics: OpenRouterDiagnostics) => void;
}

export class OpenRouterAdapter implements LlmProviderAdapter {
  private readonly apiKey: string | null;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly maxTokens: number;
  private readonly fetchImpl: typeof fetch;
  private readonly onDiagnostic: ((diagnostics: OpenRouterDiagnostics) => void) | null;

  constructor(options: OpenRouterAdapterOptions) {
    const trimmedKey = options.apiKey?.trim() ?? '';
    this.apiKey = trimmedKey.length > 0 ? trimmedKey : null;
    this.model = options.model?.trim() || ALLOWED_OPENROUTER_MODEL;
    this.timeoutMs = Math.min(45000, Math.max(1000, options.timeoutMs ?? 20000));
    this.maxTokens = Math.min(4096, Math.max(512, options.maxTokens ?? 4096));
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.onDiagnostic = options.onDiagnostic ?? null;
  }

  get isConfigured(): boolean {
    return this.apiKey !== null && this.model === ALLOWED_OPENROUTER_MODEL;
  }

  async generateStructuredAdvice(request: AdvisorLlmRequest): Promise<AdvisorLlmResult> {
    const startedAt = Date.now();

    if (this.model !== ALLOWED_OPENROUTER_MODEL) {
      return this.fail(
        'paid_model_rejected',
        `AI adaptation is restricted exclusively to "${ALLOWED_OPENROUTER_MODEL}". Non-free models are blocked.`,
        { durationMs: Date.now() - startedAt, modelReturned: null, finishReason: null, usage: null }
      );
    }

    if (!this.apiKey) {
      return this.fail(
        'missing_api_key',
        'OpenRouter API key is not configured. Your deterministic learning path and progress tracking remain fully functional.',
        { durationMs: Date.now() - startedAt, modelReturned: null, finishReason: null, usage: null }
      );
    }

    const combinedChars = request.systemPrompt.length + request.userPrompt.length;
    if (combinedChars > MAX_COMBINED_PROMPT_CHARS) {
      return this.fail(
        'provider_error',
        'Learning path payload exceeded the bounded prompt budget for free-tier adaptation.',
        { durationMs: Date.now() - startedAt, modelReturned: null, finishReason: null, usage: null }
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await this.fetchImpl(OPENROUTER_CHAT_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          'X-Title': 'StackBridge'
        },
        body: JSON.stringify({
          model: ALLOWED_OPENROUTER_MODEL,
          stream: false,
          max_tokens: this.maxTokens,
          reasoning: { effort: 'low' },
          provider: { require_parameters: true },
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: request.schemaName,
              strict: true,
              schema: request.jsonSchema
            }
          },
          messages: [
            { role: 'system', content: request.systemPrompt },
            { role: 'user', content: request.userPrompt }
          ]
        }),
        signal: controller.signal
      });
    } catch (error) {
      clearTimeout(timer);
      const durationMs = Date.now() - startedAt;
      if (error instanceof Error && error.name === 'AbortError') {
        return this.fail(
          'timeout',
          'AI advisor request timed out before completing. Your deterministic learning path and progress remain unchanged.',
          { durationMs, modelReturned: null, finishReason: null, usage: null }
        );
      }
      return this.fail(
        'network_error',
        'Unable to reach OpenRouter due to a network failure. Your deterministic learning path remains unchanged.',
        { durationMs, modelReturned: null, finishReason: null, usage: null }
      );
    } finally {
      clearTimeout(timer);
    }

    const durationMs = Date.now() - startedAt;

    if (!response.ok) {
      const failure = this.mapHttpFailure(response.status);
      return this.fail(failure.reason, failure.userMessage, {
        durationMs,
        modelReturned: null,
        finishReason: null,
        usage: null
      });
    }

    let rawEnvelope: unknown;
    try {
      rawEnvelope = await response.json();
    } catch {
      return this.fail(
        'malformed_json',
        'AI advisor returned unreadable provider output. Deterministic learning path preserved.',
        { durationMs, modelReturned: null, finishReason: null, usage: null }
      );
    }

    const parsedEnvelope = OpenRouterResponseSchema.safeParse(rawEnvelope);
    if (!parsedEnvelope.success) {
      return this.fail(
        'invalid_schema',
        'AI advisor response structure was incomplete. Deterministic learning path preserved.',
        { durationMs, modelReturned: null, finishReason: null, usage: null }
      );
    }

    const choice = parsedEnvelope.data.choices[0]!;
    const finishReason = choice.finish_reason ?? null;
    const rawContent = choice.message?.content ?? '';
    const modelUsed = this.sanitizeModelName(parsedEnvelope.data.model);
    const usage = this.extractUsage(parsedEnvelope.data.usage);

    if (finishReason === 'length') {
      return this.fail(
        'truncated_response',
        'AI advisor response was truncated before finishing. Your deterministic learning path remains unchanged.',
        { durationMs, modelReturned: modelUsed, finishReason, usage }
      );
    }

    if (rawContent.trim().length === 0) {
      return this.fail(
        'empty_response',
        'AI advisor returned an empty response from the free model pool. Please try again or continue with your deterministic path.',
        { durationMs, modelReturned: modelUsed, finishReason, usage }
      );
    }

    const diagnostics: OpenRouterDiagnostics = {
      durationMs,
      modelReturned: modelUsed,
      finishReason,
      failureCategory: null,
      usage
    };
    this.emitDiagnostic(diagnostics);

    return {
      ok: true,
      rawContent,
      modelUsed,
      finishReason,
      diagnostics
    };
  }

  private fail(
    reason: AdvisorFailureReason,
    userMessage: string,
    meta: Omit<OpenRouterDiagnostics, 'failureCategory'>
  ): AdvisorLlmFailure {
    const diagnostics: OpenRouterDiagnostics = {
      ...meta,
      failureCategory: reason
    };
    this.emitDiagnostic(diagnostics);
    return {
      ok: false,
      reason,
      userMessage,
      diagnostics
    };
  }

  private emitDiagnostic(diagnostics: OpenRouterDiagnostics): void {
    if (this.onDiagnostic) {
      this.onDiagnostic(diagnostics);
      return;
    }
    if (process.env.NODE_ENV !== 'test') {
      console.info('[StackBridge AI]', JSON.stringify(diagnostics));
    }
  }

  private extractUsage(rawUsage: z.infer<typeof OpenRouterUsageSchema>): OpenRouterTokenUsage | null {
    if (!rawUsage) {
      return null;
    }
    return {
      promptTokens: rawUsage.prompt_tokens ?? null,
      completionTokens: rawUsage.completion_tokens ?? null,
      totalTokens: rawUsage.total_tokens ?? null,
      reasoningTokens: rawUsage.completion_tokens_details?.reasoning_tokens ?? null
    };
  }

  private mapHttpFailure(status: number): { reason: AdvisorFailureReason; userMessage: string } {
    if (status === 401 || status === 403) {
      return {
        reason: 'auth_failed',
        userMessage:
          'OpenRouter rejected the configured API credentials. Verify OPENROUTER_API_KEY and try again.'
      };
    }
    if (status === 402) {
      return {
        reason: 'insufficient_credits',
        userMessage:
          'Provider blocked the request due to billing/credit limits. Paid routing is disabled; your deterministic path remains active.'
      };
    }
    if (status === 429) {
      return {
        reason: 'rate_limited',
        userMessage:
          'OpenRouter free-tier rate limit was reached. Please wait briefly before retrying or continue with your deterministic path.'
      };
    }
    return {
      reason: 'provider_error',
      userMessage:
        'OpenRouter could not complete the adaptation request right now. Your deterministic learning path remains unchanged.'
    };
  }

  private sanitizeModelName(model: string | undefined): string {
    const cleaned = (model ?? '').trim();
    if (!cleaned || cleaned.length > 120) {
      return ALLOWED_OPENROUTER_MODEL;
    }
    return cleaned;
  }
}
