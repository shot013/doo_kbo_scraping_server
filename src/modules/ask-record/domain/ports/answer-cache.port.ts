/** 같은 질문의 답을 잠깐 다시 쓰기 위한 캐시. */
export interface AnswerCache {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlMs: number): Promise<void>;
}

export const ANSWER_CACHE = Symbol('ANSWER_CACHE');
