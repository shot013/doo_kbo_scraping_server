import { BadRequestException } from '@nestjs/common';
import type { AskQuestionFilter } from '../../ask-record/application/ask-grading.service';
import type { DbQuerySortBy } from '../../db-metrics/application/db-metrics.service';
import {
  METRIC_SCOPES,
  type MetricScope,
} from '../../server-metrics/domain/request-category';

export type AdminInterval = 'hour' | 'day';

export interface AdminRange {
  from: Date;
  to: Date;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
export const MAX_RANGE_DAYS = 92;
export const ADMIN_MAX_LIMIT = 100;

function parseInstant(name: string, value: string | undefined): Date | null {
  if (value === undefined || value === '') return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`${name} must be an ISO 8601 date-time`);
  }
  return date;
}

/** 기본은 지금부터 24시간 전까지. 최대 92일. */
export function parseAdminRange(
  from: string | undefined,
  to: string | undefined,
  now: Date = new Date(),
): AdminRange {
  const end = parseInstant('to', to) ?? now;
  const start = parseInstant('from', from) ?? new Date(end.getTime() - DAY_MS);
  if (start.getTime() >= end.getTime()) {
    throw new BadRequestException('from must be earlier than to');
  }
  if (end.getTime() - start.getTime() > MAX_RANGE_DAYS * DAY_MS) {
    throw new BadRequestException(
      `range must not exceed ${MAX_RANGE_DAYS} days`,
    );
  }
  return { from: start, to: end };
}

/** 지정하지 않으면 3일 이하는 hour, 그보다 길면 day. */
export function parseAdminInterval(
  value: string | undefined,
  range: AdminRange,
): AdminInterval {
  if (value === undefined || value === '') {
    return range.to.getTime() - range.from.getTime() <= 3 * DAY_MS
      ? 'hour'
      : 'day';
  }
  if (value === 'hour' || value === 'day') return value;
  throw new BadRequestException('interval must be one of: hour, day');
}

export function parseAdminPage(
  page: string | undefined,
  limit: string | undefined,
): { page: number; limit: number } {
  const parse = (name: string, value: string | undefined, fallback: number) => {
    if (value === undefined || value === '') return fallback;
    if (/^\d+$/.test(value) && Number(value) > 0) return Number(value);
    throw new BadRequestException(`${name} must be a positive integer`);
  };
  return {
    page: parse('page', page, 1),
    limit: Math.min(parse('limit', limit, 20), ADMIN_MAX_LIMIT),
  };
}

/** 순위 목록의 개수. 기본 20, 최대 100(넘으면 100으로 줄인다). */
export function parseAdminLimit(limit: string | undefined): number {
  return parseAdminPage(undefined, limit).limit;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 설치 id. 저장할 때처럼 소문자로 맞춘다. */
export function parseInstallId(value: string): string {
  if (UUID_PATTERN.test(value)) return value.toLowerCase();
  throw new BadRequestException('installId must be a UUID');
}

/** AI 질문 id. */
export function parseQuestionId(name: string, value: string): string {
  if (UUID_PATTERN.test(value)) return value.toLowerCase();
  throw new BadRequestException(`${name} must be a UUID`);
}

const ASK_QUESTION_FILTERS: readonly AskQuestionFilter[] = [
  'all',
  'ungraded',
  'wrong',
];

/** AI 질문 목록 거르기. 생략하면 전체. */
export function parseAskQuestionFilter(
  value: string | undefined,
): AskQuestionFilter {
  if (value === undefined || value === '') return 'all';
  const filter = ASK_QUESTION_FILTERS.find((f) => f === value);
  if (filter) return filter;
  throw new BadRequestException(
    `filter must be one of: ${ASK_QUESTION_FILTERS.join(', ')}`,
  );
}

export const INSTALL_EVENTS_LIMIT = 100;

/** 기록 창 조회. 커서(before, after, around)는 원본 기록 id이고 하나만 받는다. limit 기본·최대 100. */
export function parseInstallEventsQuery(
  q: Record<string, string | undefined>,
): {
  cursor: { before?: number; after?: number; around?: number };
  limit: number;
} {
  const id = (name: string, value: string | undefined) => {
    if (value === undefined || value === '') return undefined;
    if (/^\d{1,15}$/.test(value) && Number(value) > 0) return Number(value);
    throw new BadRequestException(`${name} must be a positive integer`);
  };
  const cursor = {
    before: id('before', q.before),
    after: id('after', q.after),
    around: id('around', q.around),
  };
  const given = Object.values(cursor).filter((v) => v !== undefined).length;
  if (given > 1) {
    throw new BadRequestException(
      'only one of before, after, around can be given',
    );
  }
  const limit = id('limit', q.limit) ?? INSTALL_EVENTS_LIMIT;
  return { cursor, limit: Math.min(limit, INSTALL_EVENTS_LIMIT) };
}

const DB_SORT_KEYS: readonly DbQuerySortBy[] = [
  'totalMs',
  'calls',
  'avgMs',
  'maxMs',
];

export function parseDbSortBy(value: string | undefined): DbQuerySortBy {
  if (value === undefined || value === '') return 'totalMs';
  const key = DB_SORT_KEYS.find((k) => k === value);
  if (key) return key;
  throw new BadRequestException(
    `sortBy must be one of: ${DB_SORT_KEYS.join(', ')}`,
  );
}

/** Postgres queryid는 부호 있는 bigint라 문자열로 받는다. */
export function parseDbQueryId(value: string | undefined): string | undefined {
  if (value === undefined || value === '') return undefined;
  if (/^-?\d{1,19}$/.test(value)) return value;
  throw new BadRequestException('queryId must be an integer');
}

/** 서버 지표 조회 범위. 생략하면 앱 API만(`app`). */
export function parseAdminScope(value: string | undefined): MetricScope {
  if (value === undefined || value === '') return 'app';
  const scope = METRIC_SCOPES.find((s) => s === value);
  if (scope) return scope;
  throw new BadRequestException(
    `scope must be one of: ${METRIC_SCOPES.join(', ')}`,
  );
}
