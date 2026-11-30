import { Inject, Injectable } from '@nestjs/common';
import {
  DB_METRICS_REPOSITORY,
  DbMetricRange,
  DbQueryAggregate,
  DbTimeInterval,
} from '../domain/repositories/db-metrics.repository';
import type { DbMetricsRepository } from '../domain/repositories/db-metrics.repository';

export type DbQuerySortBy = 'totalMs' | 'calls' | 'avgMs' | 'maxMs';

export interface DbQuerySummary {
  queryId: string;
  query: string;
  calls: number;
  avgMs: number | null;
  maxMs: number | null;
  totalMs: number;
  share: number | null;
}

export interface DbTotals {
  queryCount: number;
  calls: number;
  avgMs: number | null;
  maxMs: number | null;
  totalMs: number;
}

export interface DbTimeseriesPoint {
  time: string;
  calls: number;
  avgMs: number | null;
  maxMs: number | null;
  totalMs: number;
}

export interface DbOverview {
  calls: number;
  avgMs: number | null;
  slowestQuery: { queryId: string; query: string; maxMs: number } | null;
}

/** 쿼리 실행 시간은 1ms 미만이 흔해 소수 둘째 자리까지 남긴다. */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function avg(agg: DbQueryAggregate): number | null {
  return agg.calls > 0 ? round(agg.totalMs / agg.calls) : null;
}

function maxOf(agg: DbQueryAggregate): number | null {
  return agg.maxMs === null ? null : round(agg.maxMs);
}

/** 정렬 값이 없는 행(null)은 뒤로 보낸다. */
function sortValue(item: DbQuerySummary, sortBy: DbQuerySortBy): number {
  return item[sortBy] ?? -1;
}

@Injectable()
export class DbMetricsService {
  constructor(
    @Inject(DB_METRICS_REPOSITORY)
    private readonly repository: DbMetricsRepository,
  ) {}

  isEnabled(): Promise<boolean> {
    return this.repository.isEnabled();
  }

  async queries(
    range: DbMetricRange,
    sortBy: DbQuerySortBy,
    limit: number,
  ): Promise<{ totals: DbTotals; items: DbQuerySummary[] }> {
    const rows = await this.repository.aggregateByQuery(range);
    const calls = rows.reduce((sum, r) => sum + r.calls, 0);
    const totalMs = rows.reduce((sum, r) => sum + r.totalMs, 0);
    const maxes = rows
      .map((r) => r.maxMs)
      .filter((v): v is number => v !== null);

    const items = rows
      .map((agg) => ({
        queryId: agg.queryId ?? '',
        query: agg.query ?? '',
        calls: agg.calls,
        avgMs: avg(agg),
        maxMs: maxOf(agg),
        totalMs: round(agg.totalMs),
        share: totalMs > 0 ? agg.totalMs / totalMs : null,
      }))
      .sort(
        (a, b) =>
          sortValue(b, sortBy) - sortValue(a, sortBy) ||
          b.totalMs - a.totalMs ||
          a.queryId.localeCompare(b.queryId),
      )
      .slice(0, limit);

    return {
      totals: {
        queryCount: rows.length,
        calls,
        avgMs: calls > 0 ? round(totalMs / calls) : null,
        maxMs: maxes.length > 0 ? round(Math.max(...maxes)) : null,
        totalMs: round(totalMs),
      },
      items,
    };
  }

  async timeseries(
    range: DbMetricRange,
    interval: DbTimeInterval,
    queryId?: string,
  ): Promise<DbTimeseriesPoint[]> {
    const rows = await this.repository.aggregateByTime(
      range,
      interval,
      queryId,
    );
    return rows
      .map((agg) => ({
        time: (agg.time ?? range.from).toISOString(),
        calls: agg.calls,
        avgMs: avg(agg),
        maxMs: maxOf(agg),
        totalMs: round(agg.totalMs),
      }))
      .sort((a, b) => a.time.localeCompare(b.time));
  }

  async overview(range: DbMetricRange): Promise<DbOverview> {
    const { totals, items } = await this.queries(range, 'maxMs', 1);
    const slowest = items[0];
    return {
      calls: totals.calls,
      avgMs: totals.avgMs,
      slowestQuery:
        slowest && slowest.maxMs !== null
          ? {
              queryId: slowest.queryId,
              query: slowest.query,
              maxMs: slowest.maxMs,
            }
          : null,
    };
  }
}
