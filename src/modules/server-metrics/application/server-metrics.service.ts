import { Inject, Injectable } from '@nestjs/common';
import {
  buildPaginatedResult,
  PaginatedResult,
} from '../../../common/pagination/pagination';
import { histogramPercentile } from '../domain/latency-histogram';
import { categorizeRequest } from '../domain/request-category';
import type { MetricScope, RequestCategory } from '../domain/request-category';
import {
  MetricRange,
  RequestMetricAggregate,
  SERVER_METRICS_REPOSITORY,
  ServerErrorLog,
  TimeInterval,
} from '../domain/repositories/server-metrics.repository';
import type { ServerMetricsRepository } from '../domain/repositories/server-metrics.repository';

export interface ServerTotals {
  requestCount: number;
  clientErrorCount: number;
  serverErrorCount: number;
  errorRate: number | null;
  avgMs: number | null;
  p95Ms: number | null;
  directCount: number;
  cloudfrontCount: number;
}

export interface EndpointSummary {
  method: string;
  route: string;
  category: RequestCategory;
  requestCount: number;
  clientErrorCount: number;
  serverErrorCount: number;
  errorRate: number | null;
  avgMs: number | null;
  p95Ms: number | null;
  maxMs: number | null;
}

export interface ServerTimeseriesPoint {
  time: string;
  requestCount: number;
  serverErrorCount: number;
  avgMs: number | null;
  p95Ms: number | null;
}

export interface CategorizedServerErrorLog extends ServerErrorLog {
  category: RequestCategory;
}

export interface StatusCodePoint {
  time: string;
  statusCode: number;
  count: number;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function stats(agg: RequestMetricAggregate | undefined) {
  if (!agg || agg.requestCount === 0) {
    return { errorRate: null, avgMs: null, p95Ms: null };
  }
  return {
    errorRate: agg.serverErrorCount / agg.requestCount,
    avgMs: round(agg.totalDurationMs / agg.requestCount),
    p95Ms: histogramPercentile(agg.durationBuckets, 0.95, agg.maxDurationMs),
  };
}

@Injectable()
export class ServerMetricsService {
  constructor(
    @Inject(SERVER_METRICS_REPOSITORY)
    private readonly repository: ServerMetricsRepository,
  ) {}

  async totals(
    range: MetricRange,
    scope: MetricScope = 'all',
  ): Promise<ServerTotals> {
    const [agg] = await this.repository.aggregate({
      ...range,
      scope,
      groupBy: 'total',
    });
    return {
      requestCount: agg?.requestCount ?? 0,
      clientErrorCount: agg?.clientErrorCount ?? 0,
      serverErrorCount: agg?.serverErrorCount ?? 0,
      directCount: agg?.directCount ?? 0,
      cloudfrontCount: agg?.cloudfrontCount ?? 0,
      ...stats(agg),
    };
  }

  async endpoints(
    range: MetricRange,
    scope: MetricScope = 'all',
  ): Promise<EndpointSummary[]> {
    const rows = await this.repository.aggregate({
      ...range,
      scope,
      groupBy: 'endpoint',
    });
    return rows
      .map((agg) => ({
        method: agg.method ?? '',
        route: agg.route ?? '',
        category: categorizeRequest(agg.method ?? '', agg.route ?? ''),
        requestCount: agg.requestCount,
        clientErrorCount: agg.clientErrorCount,
        serverErrorCount: agg.serverErrorCount,
        maxMs: agg.maxDurationMs,
        ...stats(agg),
      }))
      .sort((a, b) => b.requestCount - a.requestCount);
  }

  async timeseries(
    range: MetricRange,
    interval: TimeInterval,
    filter: { method?: string; route?: string } = {},
    scope: MetricScope = 'all',
  ): Promise<ServerTimeseriesPoint[]> {
    const rows = await this.repository.aggregate({
      ...range,
      ...filter,
      scope,
      groupBy: 'time',
      interval,
    });
    return rows
      .map((agg) => {
        const { avgMs, p95Ms } = stats(agg);
        return {
          time: (agg.time ?? range.from).toISOString(),
          requestCount: agg.requestCount,
          serverErrorCount: agg.serverErrorCount,
          avgMs,
          p95Ms,
        };
      })
      .sort((a, b) => a.time.localeCompare(b.time));
  }

  async statusCodes(
    range: MetricRange,
    interval: TimeInterval,
    scope: MetricScope = 'all',
  ): Promise<StatusCodePoint[]> {
    const rows = await this.repository.aggregate({
      ...range,
      scope,
      groupBy: 'time-status',
      interval,
    });
    return rows
      .map((agg) => ({
        time: (agg.time ?? range.from).toISOString(),
        statusCode: agg.statusCode ?? 0,
        count: agg.requestCount,
      }))
      .sort(
        (a, b) => a.time.localeCompare(b.time) || a.statusCode - b.statusCode,
      );
  }

  async errors(
    range: MetricRange,
    page: number,
    limit: number,
    scope: MetricScope = 'all',
  ): Promise<PaginatedResult<CategorizedServerErrorLog>> {
    const [rows, total] = await this.repository.findErrors(
      range,
      (page - 1) * limit,
      limit,
      scope,
    );
    return buildPaginatedResult(
      rows.map((row) => ({
        ...row,
        category: categorizeRequest(row.method, row.route),
      })),
      total,
      page,
      limit,
    );
  }
}
