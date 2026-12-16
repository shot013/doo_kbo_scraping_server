import type { AskStatus, FeedbackRating } from '../ask-record';

export interface QuestionLogCreate {
  installId: string;
  question: string;
}

export interface QuestionLogResult {
  status: Exclude<AskStatus, 'LIMITED'>;
  sql: string | null;
  model: string | null;
  attempts: number;
  rowCount: number | null;
  answer: string | null;
  error: string | null;
  cached: boolean;
  latencyMs: number;
  costUsd: number;
}

export type RatingOutcome = 'saved' | 'not_found' | 'already_rated';

/** 질문 기록(90일 보관). 하루 횟수 제한도 이 기록으로 센다. */
export interface QuestionLogRepository {
  create(entry: QuestionLogCreate): Promise<string>;
  complete(id: string, result: QuestionLogResult): Promise<void>;
  countSince(since: Date, installId?: string): Promise<number>;
  rate(
    id: string,
    installId: string,
    rating: FeedbackRating,
  ): Promise<RatingOutcome>;
  deleteBefore(before: Date): Promise<number>;
}

export const QUESTION_LOG_REPOSITORY = Symbol('QUESTION_LOG_REPOSITORY');
