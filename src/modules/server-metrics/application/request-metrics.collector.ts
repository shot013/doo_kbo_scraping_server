import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
} from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import {
  emptyHistogram,
  latencyBucketIndex,
} from '../domain/latency-histogram';
import {
  RequestMetricBucket,
  RequestVia,
  SERVER_METRICS_REPOSITORY,
  ServerErrorLogInput,
} from '../domain/repositories/server-metrics.repository';
import type { ServerMetricsRepository } from '../domain/repositories/server-metrics.repository';

export interface RecordedRequest {
  method: string;
  route: string;
  path: string;
  statusCode: number;
  via: RequestVia;
  durationMs: number;
  message: string | null;
  at: Date;
}

const BUCKET_MS = 60 * 60 * 1000;
const MAX_PENDING_ERRORS = 500;
const MAX_MESSAGE_LENGTH = 1000;

/*
 * 요청마다 DB에 쓰지 않고 메모리에서 1시간 구간별로 합산했다가 1분마다 upsert한다.
 * 운영 서버 메모리가 적어 키 수(라우트 × 상태 코드 × 접속 경로)만큼만 쌓이고, 5xx 원본은 상한을 둔다.
 */
@Injectable()
export class RequestMetricsCollector implements OnApplicationShutdown {
  private readonly logger = new Logger(RequestMetricsCollector.name);
  private buckets = new Map<string, RequestMetricBucket>();
  private errors: ServerErrorLogInput[] = [];
  private droppedErrors = 0;

  constructor(
    @Inject(SERVER_METRICS_REPOSITORY)
    private readonly repository: ServerMetricsRepository,
  ) {}

  record(request: RecordedRequest): void {
    const bucketStart = new Date(
      Math.floor(request.at.getTime() / BUCKET_MS) * BUCKET_MS,
    );
    const key = [
      bucketStart.getTime(),
      request.method,
      request.route,
      request.statusCode,
      request.via,
    ].join('|');

    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = {
        bucketStart,
        method: request.method,
        route: request.route,
        statusCode: request.statusCode,
        via: request.via,
        requestCount: 0,
        totalDurationMs: 0,
        maxDurationMs: 0,
        durationBuckets: emptyHistogram(),
      };
      this.buckets.set(key, bucket);
    }
    bucket.requestCount += 1;
    bucket.totalDurationMs += request.durationMs;
    bucket.maxDurationMs = Math.max(bucket.maxDurationMs, request.durationMs);
    bucket.durationBuckets[latencyBucketIndex(request.durationMs)] += 1;

    if (request.statusCode >= 500) {
      if (this.errors.length >= MAX_PENDING_ERRORS) {
        this.droppedErrors += 1;
        return;
      }
      this.errors.push({
        occurredAt: request.at,
        method: request.method,
        route: request.route,
        path: request.path.slice(0, 512),
        statusCode: request.statusCode,
        message: request.message?.slice(0, MAX_MESSAGE_LENGTH) ?? null,
        via: request.via,
      });
    }
  }

  @Interval(60_000)
  async flush(): Promise<void> {
    if (this.buckets.size === 0 && this.errors.length === 0) return;
    const buckets = [...this.buckets.values()];
    const errors = this.errors;
    const dropped = this.droppedErrors;
    this.buckets = new Map();
    this.errors = [];
    this.droppedErrors = 0;

    // 실패하면 이번 묶음은 버린다. 다시 쌓으면 DB 장애 동안 메모리가 계속 늘어난다.
    try {
      await this.repository.upsertBuckets(buckets);
      await this.repository.insertErrors(errors);
      if (dropped > 0) {
        this.logger.warn(`dropped ${dropped} server error logs (buffer full)`);
      }
    } catch (err) {
      this.logger.warn(
        `failed to flush request metrics: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.flush();
  }
}
