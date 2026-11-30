import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SERVER_METRICS_REPOSITORY } from '../domain/repositories/server-metrics.repository';
import type { ServerMetricsRepository } from '../domain/repositories/server-metrics.repository';

const DAY_MS = 24 * 60 * 60 * 1000;
export const FIVE_MINUTE_RETENTION_DAYS = 90;
export const ERROR_LOG_RETENTION_DAYS = 30;

@Injectable()
export class ServerMetricsRetention {
  private readonly logger = new Logger(ServerMetricsRetention.name);

  constructor(
    @Inject(SERVER_METRICS_REPOSITORY)
    private readonly repository: ServerMetricsRepository,
  ) {}

  /** 경기·스크랩이 없는 새벽에 5분 집계를 하루 단위로 줄이고 오래된 5xx 원본을 지운다. */
  @Cron('0 30 4 * * *', { timeZone: 'Asia/Seoul' })
  async run(now: Date = new Date()): Promise<void> {
    try {
      const rolled = await this.repository.rollUpToDaily(
        new Date(now.getTime() - FIVE_MINUTE_RETENTION_DAYS * DAY_MS),
      );
      const deleted = await this.repository.deleteErrorsBefore(
        new Date(now.getTime() - ERROR_LOG_RETENTION_DAYS * DAY_MS),
      );
      this.logger.log(
        `rolled up ${rolled} request metric rows, deleted ${deleted} error logs`,
      );
    } catch (err) {
      this.logger.error(
        `metrics retention failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
