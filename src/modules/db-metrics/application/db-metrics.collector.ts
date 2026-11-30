import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DB_METRICS_REPOSITORY } from '../domain/repositories/db-metrics.repository';
import type { DbMetricsRepository } from '../domain/repositories/db-metrics.repository';

const HOUR_MS = 60 * 60 * 1000;

/** 정각에 돌면 방금 끝난 1시간 구간의 시작 시각. 몇 초 늦게 돌아도 같은 구간이 된다. */
export function previousHourStart(now: Date): Date {
  return new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS - HOUR_MS);
}

/*
 * 매시 정각에 pg_stat_statements를 읽어 직전 1시간 구간으로 저장하고 통계를 비운다.
 * 차이 계산 대신 비우는 방식이라 구간 최대 실행 시간이 정확하고, 앱이 재시작해도 이전 스냅샷이 필요 없다.
 * 앱이 내려가 있던 시간의 값은 다음 수집 때 그 직전 구간으로 함께 들어간다.
 */
@Injectable()
export class DbMetricsCollector {
  private readonly logger = new Logger(DbMetricsCollector.name);
  private warnedDisabled = false;

  constructor(
    @Inject(DB_METRICS_REPOSITORY)
    private readonly repository: DbMetricsRepository,
  ) {}

  @Cron('0 0 * * * *', { timeZone: 'Asia/Seoul' })
  async collect(now: Date = new Date()): Promise<void> {
    try {
      if (!(await this.repository.isEnabled())) {
        if (!this.warnedDisabled) {
          this.logger.warn(
            'pg_stat_statements is not loaded; skipping DB metrics (see DEPLOY_RUNBOOK)',
          );
          this.warnedDisabled = true;
        }
        return;
      }
      this.warnedDisabled = false;
      const stats = await this.repository.readAndResetStats();
      await this.repository.saveHour(previousHourStart(now), stats);
    } catch (err) {
      this.logger.warn(
        `failed to collect DB metrics: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
