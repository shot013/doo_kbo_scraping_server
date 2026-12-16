import type { ResultTable } from '../ask-record';

/** 질문과 근거 표로 한두 문장 답을 쓴다. */
export interface AnswerWriter {
  isConfigured(): boolean;
  write(
    question: string,
    basis: string,
    table: ResultTable,
  ): Promise<{ text: string; costUsd: number }>;
}

export const ANSWER_WRITER = Symbol('ANSWER_WRITER');
