import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { APP_METRICS_REPOSITORY } from '../domain/repositories/app-metrics.repository';
import type { AppMetricsRepository } from '../domain/repositories/app-metrics.repository';

const DAY_MS = 24 * 60 * 60 * 1000;
export const APP_EVENT_RETENTION_DAYS = 90;

@Injectable()
export class AppMetricsRetention {
  private readonly logger = new Logger(AppMetricsRetention.name);

  constructor(
    @Inject(APP_METRICS_REPOSITORY)
    private readonly repository: AppMetricsRepository,
  ) {}

  /** 새벽에 90일 지난 1시간 집계를 하루 단위로 줄이고 원본 이벤트를 지운다. 날짜별 설치는 계속 둔다. */
  @Cron('0 40 4 * * *', { timeZone: 'Asia/Seoul' })
  async run(now: Date = new Date()): Promise<void> {
    const before = new Date(now.getTime() - APP_EVENT_RETENTION_DAYS * DAY_MS);
    try {
      const rolled = await this.repository.rollUpToDaily(before);
      const deleted = await this.repository.deleteEventsBefore(before);
      this.logger.log(
        `rolled up ${rolled} app metric rows, deleted ${deleted} app events`,
      );
    } catch (err) {
      this.logger.error(
        `app metrics retention failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
