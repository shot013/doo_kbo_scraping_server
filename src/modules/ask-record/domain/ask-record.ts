/** 기록 질문(KAN-164) 요청·응답 형식. 앱과의 약속은 README "Ask Record" 절. */

export const QUESTION_MAX_LENGTH = 100;
export const MAX_RESULT_ROWS = 10;

export type AskStatus =
  'ANSWERED' | 'OUT_OF_SCOPE' | 'NO_RECORD' | 'LIMITED' | 'ERROR';

export type LimitKind = 'INSTALL_DAILY' | 'GLOBAL_DAILY' | 'IP_MINUTE';

export type FeedbackRating = 'GOOD' | 'BAD';

export type CellValue = string | number | null;

export interface ResultColumn {
  label: string;
  type: 'text' | 'number';
}

export interface ResultTable {
  columns: ResultColumn[];
  rows: CellValue[][];
  hasMore: boolean;
}

export interface AskAnswer {
  status: 'ANSWERED' | 'OUT_OF_SCOPE' | 'NO_RECORD';
  answerId: string;
  question: string;
  answer: string | null;
  basis: string | null;
  columns: ResultColumn[] | null;
  rows: CellValue[][] | null;
  hasMore: boolean;
  /** 답할 수 있는 시즌(예: "2026 시즌"). 앱의 범위 안내와 범위 밖·기록 없음 카드에 쓴다. */
  seasonRange: string;
}

/** [2025, 2026] → "2025~2026 시즌", [2024, 2026] → "2024, 2026 시즌". 비어 있으면 null. */
export function formatSeasonRange(seasons: readonly number[]): string | null {
  const sorted = [...new Set(seasons)].sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const contiguous = sorted.every(
    (year, i) => i === 0 || year === sorted[i - 1] + 1,
  );
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === last) return `${first} 시즌`;
  return contiguous ? `${first}~${last} 시즌` : `${sorted.join(', ')} 시즌`;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

/** 공백을 한 칸으로 줄이고 앞뒤를 자른다. 캐시 키와 기록에 이 값을 쓴다. */
export function normalizeQuestion(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function parseAskRequest(
  body: unknown,
): Parsed<{ installId: string; question: string }> {
  if (typeof body !== 'object' || body === null) {
    return { ok: false, reason: 'body must be an object' };
  }
  const { installId, question } = body as Record<string, unknown>;
  if (!isUuid(installId)) {
    return { ok: false, reason: 'installId must be a UUID' };
  }
  if (typeof question !== 'string') {
    return { ok: false, reason: 'question must be a string' };
  }
  const normalized = normalizeQuestion(question);
  if (normalized.length === 0 || normalized.length > QUESTION_MAX_LENGTH) {
    return {
      ok: false,
      reason: `question must be 1-${QUESTION_MAX_LENGTH} characters`,
    };
  }
  return { ok: true, value: { installId, question: normalized } };
}

export function parseFeedbackRequest(
  body: unknown,
): Parsed<{ installId: string; rating: FeedbackRating }> {
  if (typeof body !== 'object' || body === null) {
    return { ok: false, reason: 'body must be an object' };
  }
  const { installId, rating } = body as Record<string, unknown>;
  if (!isUuid(installId)) {
    return { ok: false, reason: 'installId must be a UUID' };
  }
  if (rating !== 'GOOD' && rating !== 'BAD') {
    return { ok: false, reason: 'rating must be GOOD or BAD' };
  }
  return { ok: true, value: { installId, rating } };
}
