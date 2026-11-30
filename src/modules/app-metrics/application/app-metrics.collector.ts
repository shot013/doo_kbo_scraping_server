import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
} from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { AppEventInput, kstDay } from '../domain/app-event';
import {
  APP_METRICS_REPOSITORY,
  AppDailyInstall,
  AppEventBucket,
} from '../domain/repositories/app-metrics.repository';
import type { AppMetricsRepository } from '../domain/repositories/app-metrics.repository';

const BUCKET_MS = 60 * 60 * 1000;
const MAX_PENDING_BUCKETS = 5000;
const MAX_PENDING_INSTALLS = 10000;

/*
 * 새로 저장된 이벤트만 받아 메모리에서 1시간 구간별로 합산했다가 1분마다 upsert한다.
 * 요청마다 집계 테이블을 쓰지 않고, 공개 API라 키 수에 상한을 둔다.
 */
@Injectable()
export class AppMetricsCollector implements OnApplicationShutdown {
  private readonly logger = new Logger(AppMetricsCollector.name);
  private buckets = new Map<string, AppEventBucket>();
  private installs = new Map<string, AppDailyInstall>();
  private dropped = 0;

  constructor(
    @Inject(APP_METRICS_REPOSITORY)
    private readonly repository: AppMetricsRepository,
  ) {}

  record(events: AppEventInput[]): void {
    for (const event of events) {
      this.recordBucket(event);
      this.recordInstall(event);
    }
  }

  private recordBucket(event: AppEventInput): void {
    const bucketStart = new Date(
      Math.floor(event.occurredAt.getTime() / BUCKET_MS) * BUCKET_MS,
    );
    const isScreen = event.eventType === 'screen';
    const route = (isScreen ? (event.route ?? event.name) : event.route) ?? '';
    const previousRoute = isScreen ? (event.previousRoute ?? '') : '';
    const key = JSON.stringify([
      bucketStart.getTime(),
      event.eventType,
      event.name,
      route,
      previousRoute,
      event.appVersion,
      event.platform,
    ]);

    const bucket = this.buckets.get(key);
    if (bucket) {
      bucket.eventCount += 1;
      return;
    }
    if (this.buckets.size >= MAX_PENDING_BUCKETS) {
      this.dropped += 1;
      return;
    }
    this.buckets.set(key, {
      bucketStart,
      eventType: event.eventType,
      name: event.name,
      route,
      previousRoute,
      appVersion: event.appVersion,
      platform: event.platform,
      eventCount: 1,
    });
  }

  private recordInstall(event: AppEventInput): void {
    const day = kstDay(event.occurredAt);
    const key = `${day}|${event.installId}`;
    const existing = this.installs.get(key);
    if (existing) return;
    if (this.installs.size >= MAX_PENDING_INSTALLS) return;
    this.installs.set(key, {
      day,
      installId: event.installId,
      appVersion: event.appVersion,
      platform: event.platform,
      osVersion: event.osVersion,
    });
  }

  @Interval(60_000)
  async flush(): Promise<void> {
    if (this.buckets.size === 0 && this.installs.size === 0) return;
    const buckets = [...this.buckets.values()];
    const installs = [...this.installs.values()];
    const dropped = this.dropped;
    this.buckets = new Map();
    this.installs = new Map();
    this.dropped = 0;

    // 실패하면 이번 묶음은 버린다. 다시 쌓으면 DB 장애 동안 메모리가 계속 늘어난다.
    try {
      await this.repository.upsertBuckets(buckets);
      await this.repository.insertDailyInstalls(installs);
      if (dropped > 0) {
        this.logger.warn(`dropped ${dropped} app events (bucket limit)`);
      }
    } catch (err) {
      this.logger.warn(
        `failed to flush app metrics: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.flush();
  }
}
