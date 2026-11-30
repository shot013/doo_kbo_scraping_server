import type { MetricScope } from '../request-category';

export const SERVER_METRICS_REPOSITORY = Symbol('SERVER_METRICS_REPOSITORY');

export type RequestVia = 'direct' | 'cloudfront';
export type TimeInterval = 'hour' | 'day';

/** 1시간 구간 하나의 (메서드, 라우트, 상태 코드, 접속 경로)별 합계. */
export interface RequestMetricBucket {
  bucketStart: Date;
  method: string;
  route: string;
  statusCode: number;
  via: RequestVia;
  requestCount: number;
  totalDurationMs: number;
  maxDurationMs: number;
  durationBuckets: number[];
}

export interface ServerErrorLogInput {
  occurredAt: Date;
  method: string;
  route: string;
  path: string;
  statusCode: number;
  message: string | null;
  via: RequestVia;
}

export interface ServerErrorLog extends ServerErrorLogInput {
  id: number;
}

export interface MetricRange {
  from: Date;
  to: Date;
}

/** 조회 결과 한 묶음. 키 필드는 묶는 방식에 따라 채워진다. */
export interface RequestMetricAggregate {
  method?: string;
  route?: string;
  time?: Date;
  statusCode?: number;
  requestCount: number;
  clientErrorCount: number;
  serverErrorCount: number;
  totalDurationMs: number;
  maxDurationMs: number | null;
  directCount: number;
  cloudfrontCount: number;
  durationBuckets: number[];
}

export interface RequestMetricQuery extends MetricRange {
  groupBy: 'total' | 'endpoint' | 'time' | 'time-status';
  interval?: TimeInterval;
  method?: string;
  route?: string;
  /** `app`이면 앱 API만 센다. 생략하면 `all`. */
  scope?: MetricScope;
}

export interface ServerMetricsRepository {
  upsertBuckets(buckets: RequestMetricBucket[]): Promise<void>;
  insertErrors(errors: ServerErrorLogInput[]): Promise<void>;
  aggregate(query: RequestMetricQuery): Promise<RequestMetricAggregate[]>;
  findErrors(
    range: MetricRange,
    skip: number,
    take: number,
    scope?: MetricScope,
  ): Promise<[ServerErrorLog[], number]>;
  /** `before`보다 오래된 1시간 집계를 하루(KST) 단위로 합친다. 합친 원본 행 수를 돌려준다. */
  rollUpToDaily(before: Date): Promise<number>;
  deleteErrorsBefore(before: Date): Promise<number>;
}
