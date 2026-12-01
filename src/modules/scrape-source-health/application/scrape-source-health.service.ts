import { Inject, Injectable } from '@nestjs/common';
import { ScrapeSourceHealth } from '../domain/entities/scrape-source-health.entity';
import {
  LogScrapeAttemptInput,
  SCRAPE_SOURCE_HEALTH_REPOSITORY,
  ScrapeFailureQuery,
  ScrapeRange,
  ScrapeSourceHealthFilter,
  ScrapeSourceLatest,
  ScrapeSourceSummary,
  ScrapeTimeseriesRow,
} from '../domain/repositories/scrape-source-health.repository';
import type { ScrapeSourceHealthRepository } from '../domain/repositories/scrape-source-health.repository';

@Injectable()
export class ScrapeSourceHealthService {
  constructor(
    @Inject(SCRAPE_SOURCE_HEALTH_REPOSITORY)
    private readonly repository: ScrapeSourceHealthRepository,
  ) {}

  log(entry: LogScrapeAttemptInput): Promise<ScrapeSourceHealth> {
    return this.repository.log(entry);
  }

  findAll(
    filter: ScrapeSourceHealthFilter = {},
  ): Promise<ScrapeSourceHealth[]> {
    return this.repository.findAll(filter);
  }

  summarizeBySource(range: ScrapeRange): Promise<ScrapeSourceSummary[]> {
    return this.repository.summarizeBySource(range);
  }

  timeseries(
    range: ScrapeRange,
    interval: 'hour' | 'day',
  ): Promise<ScrapeTimeseriesRow[]> {
    return this.repository.timeseries(range, interval);
  }

  findFailures(
    query: ScrapeFailureQuery,
  ): Promise<[ScrapeSourceHealth[], number]> {
    return this.repository.findFailures(query);
  }

  findLatestBySource(sourceNames: string[]): Promise<ScrapeSourceLatest[]> {
    return this.repository.findLatestBySource(sourceNames);
  }

  findFirstRunAt(sourceName: string, since: Date): Promise<Date | null> {
    return this.repository.findFirstRunAt(sourceName, since);
  }
}
