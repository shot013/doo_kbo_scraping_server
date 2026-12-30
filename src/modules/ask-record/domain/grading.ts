import type { FeedbackRating, Parsed, ResultTable } from './ask-record';
import { buildBasis } from './basis';

/** 관리자 웹 AI 질문 채점(KAN-187)의 값과 규칙. 응답 형식은 README "Admin" 절. */

/** 추천 질문을 정해 둔 SQL로 답했을 때 질문 기록의 model 값. 채점하지 않는다. */
export const SUGGESTION_MODEL = 'suggestion';

export const GRADES = ['CORRECT', 'WRONG', 'UNSURE'] as const;
export type Grade = (typeof GRADES)[number];

export type QuestionFilter = 'all' | 'ungraded' | 'wrong';

/** 처리 중에 멈춘 질문(PENDING)도 ERROR로 본다. */
export type GradingStatus = 'ANSWERED' | 'OUT_OF_SCOPE' | 'NO_RECORD' | 'ERROR';

export interface QuestionItem {
  id: string;
  askedAt: Date;
  question: string;
  status: GradingStatus;
  suggestion: boolean;
  rating: FeedbackRating | null;
  /** 추천 질문과 오류는 채점하지 않는다. */
  gradable: boolean;
  grade: Grade | null;
}

export interface StoredQuestion extends QuestionItem {
  sql: string | null;
  model: string | null;
  answer: string | null;
  rowCount: number | null;
}

export interface QuestionCounts {
  all: number;
  ungraded: number;
  wrong: number;
}

export interface GradingTotals {
  questions: number;
  typed: number;
  suggestions: number;
  /** 직접 쓴 질문 중 오류 */
  errors: number;
  gradable: number;
  correct: number;
  wrong: number;
  unsure: number;
}

export interface ModelGrades {
  model: string;
  correct: number;
  wrong: number;
  unsure: number;
}

/** 저장된 SQL을 지금 다시 실행한 표. */
export type RerunTable =
  ({ status: 'OK'; rowCount: number } & ResultTable) | { status: 'FAILED' };

export function parseGradeRequest(body: unknown): Parsed<Grade> {
  const value =
    typeof body === 'object' && body !== null
      ? (body as Record<string, unknown>).grade
      : undefined;
  const grade = GRADES.find((g) => g === value);
  return grade
    ? { ok: true, value: grade }
    : { ok: false, reason: `grade must be one of: ${GRADES.join(', ')}` };
}

/**
 * 답할 때의 기준 글자. 따로 저장하지 않아 답 문장 앞부분("2026 정규시즌 기준으로 …")에서 읽는다.
 * 답 문장에 없으면 SQL로 만들고, SQL에도 연도가 없으면 지금 시즌이 아니라 질문한 해를 쓴다.
 */
export function answeredBasis(
  question: Pick<StoredQuestion, 'status' | 'answer' | 'sql' | 'askedAt'>,
): string | null {
  if (question.status !== 'ANSWERED') return null;
  const written = /^(현재 명단 기준|\d{4} (?:정규시즌|시즌) 기준)/.exec(
    question.answer ?? '',
  );
  if (written) return written[1];
  if (!question.sql) return null;
  return buildBasis(question.sql, question.askedAt.getUTCFullYear());
}

/** 그때 줄 수. "기록 없음"은 비어 있게 저장돼 있어 0으로 바꾼다. */
export function rowCountThen(
  question: Pick<StoredQuestion, 'status' | 'rowCount'>,
): number | null {
  return question.status === 'NO_RECORD' ? 0 : question.rowCount;
}

/** 다시 실행할 SQL. 오류로 끝난 질문의 SQL은 실행되지 않던 것이라 다시 돌리지 않는다. */
export function rerunnableSql(
  question: Pick<StoredQuestion, 'status' | 'sql'>,
): string | null {
  return question.status === 'ANSWERED' || question.status === 'NO_RECORD'
    ? question.sql
    : null;
}
