import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  LlmCompletion,
  SqlModelClient,
  SqlRepair,
} from '../../domain/ports/sql-model.port';
import { buildRepairRequest } from '../../domain/sql-prompt';
import { callAnthropic } from './anthropic-messages';

export const LOCAL_SQL_TIMEOUT_MS = 3000;
/** Claude 키가 없어 로컬 모델이 유일한 모델일 때. 넘길 다음 모델이 없으니 더 기다린다. */
export const LOCAL_SQL_SOLO_TIMEOUT_MS = 15_000;
export const HAIKU_SQL_TIMEOUT_MS = 10_000;
export const SONNET_SQL_TIMEOUT_MS = 15_000;
const SQL_MAX_TOKENS = 2048;
/**
 * 로컬 모델을 메모리에서 내리지 않는다(-1). 내려가면 다음 질문이 모델을 다시 올리느라 15초를 넘겨
 * 503이 된다(2026-12-17 앱 QA 첫 질문). 맥북은 이 모델 전용이라 늘 올려 둔다.
 */
export const LOCAL_KEEP_ALIVE = -1;
/**
 * 모델을 메모리에 올리고 지시문(약 4,000토큰)을 처음부터 읽는 시간까지 기다린다.
 * 맥북 에어 M1에서 지시문 읽기만 약 28초(2026-12-18 운영에서 잼).
 */
export const LOCAL_WARM_UP_TIMEOUT_MS = 90_000;
/**
 * 질문과 깨우기 요청이 같이 쓰는 설정. num_ctx가 요청마다 다르면 Ollama가 모델을 다시 올리고
 * 읽어 둔 지시문도 버려서, 다음 질문이 지시문을 처음부터 읽느라 15초를 넘겨 503이 났다(2026-12-18).
 */
export const LOCAL_OPTIONS = { temperature: 0, num_ctx: 8192 } as const;

/**
 * 사용자 데스크탑의 Ollama(터널 주소). 설정이 없거나 3초 안에 답이 없으면 다음 모델로 넘어간다.
 * Claude 키가 없으면 다음 모델이 없으므로 15초까지 기다린다.
 */
@Injectable()
export class LocalSqlModel implements SqlModelClient {
  constructor(private readonly config: ConfigService) {}

  get timeoutMs(): number {
    return this.config.get<string>('ANTHROPIC_API_KEY')
      ? LOCAL_SQL_TIMEOUT_MS
      : LOCAL_SQL_SOLO_TIMEOUT_MS;
  }

  get name(): string {
    return `local:${this.config.get<string>('LOCAL_SQL_MODEL_NAME', '')}`;
  }

  isConfigured(): boolean {
    return Boolean(
      this.config.get<string>('LOCAL_SQL_MODEL_URL') &&
      this.config.get<string>('LOCAL_SQL_MODEL_NAME'),
    );
  }

  /**
   * 질문 때와 같은 지시문·설정으로 한 토큰만 만들게 해 모델과 읽은 지시문을 메모리에 남겨 둔다.
   * 다음 질문은 지시문 뒤의 질문만 읽으면 된다.
   */
  async warmUp(system: string): Promise<void> {
    const response = await fetch(`${this.baseUrl()}/api/chat`, {
      method: 'POST',
      signal: AbortSignal.timeout(LOCAL_WARM_UP_TIMEOUT_MS),
      headers: this.headers(),
      body: JSON.stringify({
        model: this.config.get<string>('LOCAL_SQL_MODEL_NAME'),
        stream: false,
        keep_alive: LOCAL_KEEP_ALIVE,
        options: { ...LOCAL_OPTIONS, num_predict: 1 },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: '.' },
        ],
      }),
    });
    if (!response.ok) throw new Error(`local model ${response.status}`);
  }

  async complete(
    system: string,
    question: string,
    repair?: SqlRepair,
  ): Promise<LlmCompletion> {
    const response = await fetch(`${this.baseUrl()}/api/chat`, {
      method: 'POST',
      signal: AbortSignal.timeout(this.timeoutMs),
      headers: this.headers(),
      body: JSON.stringify({
        model: this.config.get<string>('LOCAL_SQL_MODEL_NAME'),
        stream: false,
        keep_alive: LOCAL_KEEP_ALIVE,
        options: LOCAL_OPTIONS,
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
    if (!response.ok) throw new Error(`local model ${response.status}`);
    const body = (await response.json()) as {
      message?: { content?: string };
      prompt_eval_count?: number;
      eval_count?: number;
    };
    return {
      text: body.message?.content ?? '',
      inputTokens: body.prompt_eval_count ?? 0,
      outputTokens: body.eval_count ?? 0,
      costUsd: 0,
    };
  }

  private baseUrl(): string {
    return this.config
      .get<string>('LOCAL_SQL_MODEL_URL', '')
      .replace(/\/$/, '');
  }

  private headers(): Record<string, string> {
    const auth = this.config.get<string>('LOCAL_SQL_MODEL_AUTH');
    return {
      'content-type': 'application/json',
      ...(auth ? { authorization: auth } : {}),
    };
  }
}

/** 데코레이터가 있어야 생성자 타입 정보가 남아 하위 클래스도 ConfigService를 주입받는다. */
@Injectable()
abstract class ClaudeSqlModel implements SqlModelClient {
  abstract readonly name: string;
  abstract readonly timeoutMs: number;

  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.config.get<string>('ANTHROPIC_API_KEY'));
  }

  complete(
    system: string,
    question: string,
    repair?: SqlRepair,
  ): Promise<LlmCompletion> {
    return callAnthropic({
      apiKey: this.config.get<string>('ANTHROPIC_API_KEY', ''),
      model: this.name,
      effort: 'low',
      system,
      user: repair
        ? `${question}\n\n직전 답:\n${repair.previous}\n\n${buildRepairRequest(repair.error, repair.previous)}`
        : question,
      maxTokens: SQL_MAX_TOKENS,
      timeoutMs: this.timeoutMs,
    });
  }
}

@Injectable()
export class HaikuSqlModel extends ClaudeSqlModel {
  readonly name = 'claude-haiku-5-5';
  readonly timeoutMs = HAIKU_SQL_TIMEOUT_MS;
}

@Injectable()
export class SonnetSqlModel extends ClaudeSqlModel {
  readonly name = 'claude-sonnet-5-5';
  readonly timeoutMs = SONNET_SQL_TIMEOUT_MS;
}
