import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DB_METRICS_REPOSITORY } from '../domain/repositories/db-metrics.repository';
import type { DbMetricsRepository } from '../domain/repositories/db-metrics.repository';

const DAY_MS = 24 * 60 * 60 * 1000;
export const HOURLY_RETENTION_DAYS = 30;

@Injectable()
export class DbMetricsRetention {
  private readonly logger = new Logger(DbMetricsRetention.name);

  constructor(
    @Inject(DB_METRICS_REPOSITORY)
    private readonly repository: DbMetricsRepository,
  ) {}

  /** 서버 지표 정리(04:30) 뒤, 경기·스크랩이 없는 새벽에 30일 지난 1시간 집계를 하루 단위로 줄인다. */
  @Cron('0 40 4 * * *', { timeZone: 'Asia/Seoul' })
  async run(now: Date = new Date()): Promise<void> {
    try {
      const rolled = await this.repository.rollUpToDaily(
        new Date(now.getTime() - HOURLY_RETENTION_DAYS * DAY_MS),
      );
      this.logger.log(`rolled up ${rolled} DB query metric rows`);
    } catch (err) {
      this.logger.error(
        `DB metrics retention failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
