import type { LlmCompletion } from '../../domain/ports/sql-model.port';

const MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2026-10-21';

/** 1M 토큰당 달러(2026-12-16 확인). 캐시 읽기는 입력의 0.1배, 캐시 쓰기는 1.25배. */
export const CLAUDE_PRICES: Readonly<
  Record<string, { input: number; output: number }>
> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
};

export interface AnthropicRequest {
  apiKey: string;
  model: string;
  effort: 'low' | 'medium' | 'high';
  system: string;
  user: string;
  maxTokens: number;
  timeoutMs: number;
}

interface MessagesResponse {
  stop_reason: string;
  content: { type: string; text?: string }[];
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
  };
}

export class AnthropicCallError extends Error {}

/**
 * Messages API 한 번 호출. 키는 헤더로만 보내고 로그에 남기지 않는다.
 * 시스템 지시문은 질문마다 같으므로 캐시를 건다.
 */
export async function callAnthropic(
  request: AnthropicRequest,
): Promise<LlmCompletion> {
  const response = await fetch(MESSAGES_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(request.timeoutMs),
    headers: {
      'content-type': 'application/json',
      'x-api-key': request.apiKey,
      'anthropic-version': API_VERSION,
    },
    body: JSON.stringify({
      model: request.model,
      max_tokens: request.maxTokens,
      output_config: { effort: request.effort },
      system: [
        {
          type: 'text',
          text: request.system,
          cache_control: { type: 'ephemeral' },
        },
      ],
      messages: [{ role: 'user', content: request.user }],
    }),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 200);
    throw new AnthropicCallError(`anthropic ${response.status}: ${detail}`);
  }
  const body = (await response.json()) as MessagesResponse;
  if (body.stop_reason === 'refusal') {
    throw new AnthropicCallError('anthropic refusal');
  }
  const text = body.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('');
  const price = CLAUDE_PRICES[request.model] ?? { input: 0, output: 0 };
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
    inputTokens: usage.input_tokens + cacheRead + cacheWrite,
    outputTokens: usage.output_tokens,
    costUsd,
  };
}
