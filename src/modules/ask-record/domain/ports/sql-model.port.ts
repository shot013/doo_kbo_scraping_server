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
  /** repair가 있으면 직전 답과 오류를 보여 주고 고친 답을 받는다. */
  complete(
    system: string,
    question: string,
    repair?: SqlRepair,
  ): Promise<LlmCompletion>;
}

/** 직전 답이 실행되지 않았을 때 같은 모델에 고쳐 달라고 다시 물을 내용. */
export interface SqlRepair {
  /** 모델이 직전에 낸 답 그대로 */
  previous: string;
  /** 형식 검사나 DB 실행에서 난 오류 문장 */
  error: string;
}

/** 순서대로 시도할 SQL 작성 모델 목록(로컬 → Haiku → Sonnet). */
export const SQL_MODEL_CHAIN = Symbol('SQL_MODEL_CHAIN');
