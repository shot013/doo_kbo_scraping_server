import { Injectable } from '@nestjs/common';
import {
  buildPaginatedResult,
  PaginatedResult,
} from '../../../common/pagination/pagination';
import { AppMetricsService } from '../../app-metrics/application/app-metrics.service';
import { DbMetricsService } from '../../db-metrics/application/db-metrics.service';
import { ScrapeSourceHealth } from '../../scrape-source-health/domain/entities/scrape-source-health.entity';
import { ScrapeSourceHealthService } from '../../scrape-source-health/application/scrape-source-health.service';
import { ServerMetricsService } from '../../server-metrics/application/server-metrics.service';
import type { MetricScope } from '../../server-metrics/domain/request-category';
import { AdminInterval, AdminRange } from './admin-query';

export interface RecentError {
  source: 'server' | 'scrape' | 'app';
  occurredAt: string;
  title: string;
  message: string | null;
}

export interface ScrapeErrorItem {
  id: number;
  sourceName: string;
  scrapedAt: Date;
  httpStatusCode: number | null;
  errorMessage: string | null;
  targetUrl: string | null;
}

const RECENT_ERROR_COUNT = 10;

function toScrapeError(row: ScrapeSourceHealth): ScrapeErrorItem {
  return {
    id: row.id,
    sourceName: row.sourceName,
    scrapedAt: row.scrapedAt,
    httpStatusCode: row.httpStatusCode,
    errorMessage: row.errorMessage,
    targetUrl: row.targetUrl,
  };
}

/** 관리자 화면용 조회. 서버 지표, 스크래핑 기록, DB 지표, 앱 지표 모듈의 service만 조합한다. */
@Injectable()
export class AdminMetricsService {
  constructor(
    private readonly serverMetrics: ServerMetricsService,
    private readonly scrapeHealth: ScrapeSourceHealthService,
    private readonly dbMetrics: DbMetricsService,
    private readonly appMetrics: AppMetricsService,
  ) {}

  async overview(range: AdminRange, scope: MetricScope) {
    const [server, sources, serverErrors, scrapeErrors, db, app, appErrors] =
      await Promise.all([
        this.serverMetrics.totals(range, scope),
        this.scrapeHealth.summarizeBySource(range),
        this.serverMetrics.errors(range, 1, RECENT_ERROR_COUNT, scope),
        this.scrapeHealth.findFailures({
          ...range,
          skip: 0,
          take: RECENT_ERROR_COUNT,
        }),
        this.dbMetrics.overview(range),
        this.appMetrics.overview(range),
        this.appMetrics.recentErrors(range, RECENT_ERROR_COUNT),
      ]);

    const runCount = sources.reduce((sum, s) => sum + s.runCount, 0);
    const failureCount = sources.reduce((sum, s) => sum + s.failureCount, 0);

    const recentErrors: RecentError[] = [
      ...serverErrors.data.map((e) => ({
        source: 'server' as const,
        occurredAt: e.occurredAt.toISOString(),
        title: `${e.statusCode} ${e.method} ${e.route}`,
        message: e.message,
      })),
      ...scrapeErrors[0].map((e) => ({
        source: 'scrape' as const,
        occurredAt: e.scrapedAt.toISOString(),
        title: e.sourceName,
        message: e.errorMessage,
      })),
      ...appErrors.map((e) => ({
        source: 'app' as const,
        occurredAt: e.occurredAt,
        title: e.route ? `${e.name} · ${e.route}` : e.name,
        message: e.message,
      })),
    ]
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .slice(0, RECENT_ERROR_COUNT);

    return {
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      scope,
      server: {
        requestCount: server.requestCount,
        serverErrorCount: server.serverErrorCount,
        errorRate: server.errorRate,
        avgMs: server.avgMs,
        p95Ms: server.p95Ms,
      },
      scrape: {
        runCount,
        failureCount,
        successRate: runCount > 0 ? (runCount - failureCount) / runCount : null,
      },
      db,
      app,
      recentErrors,
    };
  }

  async serverEndpoints(range: AdminRange, scope: MetricScope) {
    const [totals, items] = await Promise.all([
      this.serverMetrics.totals(range, scope),
      this.serverMetrics.endpoints(range, scope),
    ]);
    return {
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      scope,
      totals,
      items,
    };
  }

  async serverTimeseries(
    range: AdminRange,
    interval: AdminInterval,
    filter: { method?: string; route?: string },
    scope: MetricScope,
  ) {
    return {
      interval,
      scope,
      items: await this.serverMetrics.timeseries(
        range,
        interval,
        filter,
        scope,
      ),
    };
  }

  async serverStatusCodes(
    range: AdminRange,
    interval: AdminInterval,
    scope: MetricScope,
  ) {
    return {
      interval,
      scope,
      items: await this.serverMetrics.statusCodes(range, interval, scope),
    };
  }

  async serverErrors(
    range: AdminRange,
    page: number,
    limit: number,
    scope: MetricScope,
  ) {
    return {
      scope,
      ...(await this.serverMetrics.errors(range, page, limit, scope)),
    };
  }

  async scrapeSources(range: AdminRange) {
    const rows = await this.scrapeHealth.summarizeBySource(range);
    return {
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      items: rows.map((row) => ({
        ...row,
        successRate: row.runCount > 0 ? row.successCount / row.runCount : null,
      })),
    };
  }

  async scrapeTimeseries(range: AdminRange, interval: AdminInterval) {
    const rows = await this.scrapeHealth.timeseries(range, interval);
    return {
      interval,
      items: rows.map((row) => ({ ...row, time: row.time.toISOString() })),
    };
  }

  async scrapeErrors(
    range: AdminRange,
    sourceName: string | undefined,
    page: number,
    limit: number,
  ): Promise<PaginatedResult<ScrapeErrorItem>> {
    const [rows, total] = await this.scrapeHealth.findFailures({
      ...range,
      sourceName,
      skip: (page - 1) * limit,
      take: limit,
    });
    return buildPaginatedResult(rows.map(toScrapeError), total, page, limit);
  }
}
