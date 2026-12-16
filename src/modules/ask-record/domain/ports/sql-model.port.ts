export interface LlmCompletion {
  text: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/** SQL 작성 모델 하나(로컬 모델, Haiku, Sonnet). timeoutMs 안에 답이 없으면 실패로 본다. */
export interface SqlModelClient {
  readonly name: string;
  readonly timeoutMs: number;
  isConfigured(): boolean;
  complete(system: string, question: string): Promise<LlmCompletion>;
}

/** 순서대로 시도할 SQL 작성 모델 목록(로컬 → Haiku → Sonnet). */
export const SQL_MODEL_CHAIN = Symbol('SQL_MODEL_CHAIN');
