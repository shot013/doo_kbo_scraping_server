import { BadRequestException } from '@nestjs/common';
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
