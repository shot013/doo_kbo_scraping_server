import {
  ScrapeSourceHealth,
  ScrapeStatus,
} from '../entities/scrape-source-health.entity';

export const SCRAPE_SOURCE_HEALTH_REPOSITORY = Symbol(
  'SCRAPE_SOURCE_HEALTH_REPOSITORY',
);

export interface LogScrapeAttemptInput {
  sourceName: string;
  targetUrl: string | null;
  status: ScrapeStatus;
  httpStatusCode: number | null;
  durationMs: number | null;
  itemsScraped: number | null;
  errorMessage: string | null;
  scrapedAt: Date;
}

export interface ScrapeSourceHealthFilter {
  sourceName?: string;
  status?: ScrapeStatus;
  limit?: number;
}

export interface ScrapeRange {
  from: Date;
  to: Date;
}

export interface ScrapeSourceSummary {
  sourceName: string;
  runCount: number;
  successCount: number;
  failureCount: number;
  avgMs: number | null;
  maxMs: number | null;
  itemsScraped: number;
  lastRunAt: Date | null;
  lastStatus: ScrapeStatus | null;
}

export interface ScrapeTimeseriesRow {
  time: Date;
  sourceName: string;
  runCount: number;
  failureCount: number;
  avgMs: number | null;
}

export interface ScrapeFailureQuery extends ScrapeRange {
  sourceName?: string;
  skip: number;
  take: number;
}

/** 소스의 마지막 실행 요약. 기간과 무관하게 전체 기록 기준이다. */
export interface ScrapeSourceLatest {
  sourceName: string;
  lastRunAt: Date;
  lastStatus: ScrapeStatus;
  lastSuccessAt: Date | null;
  /** 마지막 성공 뒤의 실패 횟수 (성공이 없으면 전체 실패 횟수). */
  consecutiveFailures: number;
}

export interface ScrapeSourceHealthRepository {
  log(entry: LogScrapeAttemptInput): Promise<ScrapeSourceHealth>;
  findAll(filter?: ScrapeSourceHealthFilter): Promise<ScrapeSourceHealth[]>;
  summarizeBySource(range: ScrapeRange): Promise<ScrapeSourceSummary[]>;
  timeseries(
    range: ScrapeRange,
    interval: 'hour' | 'day',
  ): Promise<ScrapeTimeseriesRow[]>;
  findFailures(
    query: ScrapeFailureQuery,
  ): Promise<[ScrapeSourceHealth[], number]>;
  /** 기록이 한 번도 없는 소스는 결과에 없다. */
  findLatestBySource(sourceNames: string[]): Promise<ScrapeSourceLatest[]>;
  /** since 이후 첫 실행 시각. 없으면 null. */
  findFirstRunAt(sourceName: string, since: Date): Promise<Date | null>;
}
