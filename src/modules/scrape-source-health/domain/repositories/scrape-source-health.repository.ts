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
}
