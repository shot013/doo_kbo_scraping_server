import type { SqlRepair } from '../../../src/modules/ask-record/domain/ports/sql-model.port';
import { buildRepairRequest } from '../../../src/modules/ask-record/domain/sql-prompt';

export interface ModelReply {
  text: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

export interface ModelAdapter {
  /** 결과표에 보이는 이름. 예: claude-haiku-5-5@low, ollama:qwen2.5-coder:7b */
  label: string;
  /** repair가 있으면 서버와 같은 방식으로 직전 답과 오류를 보여 주고 고친 답을 받는다. */
  ask(
    system: string,
    question: string,
    repair?: SqlRepair,
  ): Promise<ModelReply>;
}

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2026-10-21';
const REQUEST_TIMEOUT_MS = 60_000;

/** 1M 토큰당 달러(2026-12-16 확인). 캐시 읽기 0.1배, 캐시 쓰기 1.25배. */
const PRICES: Record<string, { input: number; output: number }> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
};

interface AnthropicResponse {
  stop_reason: string;
  content: { type: string; text?: string }[];
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
  };
}

/** spec 형식: claude-haiku-5-5 또는 claude-haiku-5-5@low (effort) */
export function anthropicAdapter(spec: string, apiKey: string): ModelAdapter {
  const [model, effort = 'low'] = spec.split('@');
  const price = PRICES[model];
  if (!price) throw new Error(`unknown price for ${model}`);
  return {
    label: `${model}@${effort}`,
    async ask(system, question, repair) {
      const started = Date.now();
      const user = repair
        ? `${question}\n\n직전 답:\n${repair.previous}\n\n${buildRepairRequest(repair.error, repair.previous)}`
        : question;
      const response = await fetch(ANTHROPIC_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': ANTHROPIC_VERSION,
        },
        body: JSON.stringify({
          model,
          max_tokens: 4096,
          output_config: { effort },
          system: [
            {
              type: 'text',
              text: system,
              cache_control: { type: 'ephemeral' },
            },
          ],
          messages: [{ role: 'user', content: user }],
        }),
      });
      const latencyMs = Date.now() - started;
      if (!response.ok) {
        throw new Error(
          `anthropic ${response.status}: ${await response.text()}`,
        );
      }
      const body = (await response.json()) as AnthropicResponse;
      const text =
        body.stop_reason === 'refusal'
          ? 'REFUSAL'
          : body.content
              .filter((block) => block.type === 'text')
              .map((block) => block.text ?? '')
              .join('');
      const usage = body.usage;
      const cacheRead = usage.cache_read_input_tokens ?? 0;
      const cacheWrite = usage.cache_creation_input_tokens ?? 0;
      const costUsd =
        (usage.input_tokens * price.input +
          cacheRead * price.input * 0.1 +
          cacheWrite * price.input * 1.25 +
          usage.output_tokens * price.output) /
        1_000_000;
      return {
        text,
        latencyMs,
        inputTokens: usage.input_tokens,
        outputTokens: usage.output_tokens,
        cacheReadTokens: cacheRead,
        cacheWriteTokens: cacheWrite,
        costUsd,
      };
    },
  };
}

interface OllamaResponse {
  message: { content: string };
  prompt_eval_count?: number;
  eval_count?: number;
}

/**
 * spec 형식: ollama:qwen2.5-coder:7b. baseUrl은 데스크탑 Ollama(터널 주소 포함).
 * authorization은 터널에 건 인증 헤더 값(없으면 생략).
 */
export function ollamaAdapter(
  spec: string,
  baseUrl: string,
  authorization?: string,
): ModelAdapter {
  const model = spec.replace(/^ollama:/, '');
  return {
    label: spec,
    async ask(system, question, repair) {
      const started = Date.now();
      const response = await fetch(`${baseUrl.replace(/\/$/, '')}/api/chat`, {
        method: 'POST',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          'content-type': 'application/json',
          ...(authorization ? { authorization } : {}),
        },
        body: JSON.stringify({
          model,
          stream: false,
          keep_alive: '30m',
          options: { temperature: 0, num_ctx: 8192 },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: question },
            ...(repair
              ? [
                  { role: 'assistant', content: repair.previous },
                  {
                    role: 'user',
                    content: buildRepairRequest(repair.error, repair.previous),
                  },
                ]
              : []),
          ],
        }),
      });
      const latencyMs = Date.now() - started;
      if (!response.ok) {
        throw new Error(`ollama ${response.status}: ${await response.text()}`);
      }
      const body = (await response.json()) as OllamaResponse;
      return {
        text: body.message.content,
        latencyMs,
        inputTokens: body.prompt_eval_count ?? 0,
        outputTokens: body.eval_count ?? 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costUsd: 0,
      };
    },
  };
}
