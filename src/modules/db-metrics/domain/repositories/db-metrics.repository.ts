export const DB_METRICS_REPOSITORY = Symbol('DB_METRICS_REPOSITORY');

export type DbTimeInterval = 'hour' | 'day';

export interface DbMetricRange {
  from: Date;
  to: Date;
}

/** pg_stat_statements에서 읽은 쿼리 모양 하나의 값(마지막으로 비운 뒤부터 지금까지). */
export interface DbQueryStat {
  queryId: string;
  query: string;
  calls: number;
  totalMs: number;
  maxMs: number;
  rows: number;
}

/** 기간 안에서 쿼리 하나(또는 시간 구간 하나)로 묶은 합계. */
export interface DbQueryAggregate {
  queryId?: string;
  query?: string;
  time?: Date;
  calls: number;
  totalMs: number;
  maxMs: number | null;
}

export interface DbMetricsRepository {
  /** pg_stat_statements가 shared_preload_libraries로 올라와 있고 확장이 만들어졌는지. */
  isEnabled(): Promise<boolean>;
  /** 현재 DB의 쿼리 통계를 읽고 곧바로 비운다. */
  readAndResetStats(): Promise<DbQueryStat[]>;
  /** 1시간 구간 하나의 값을 저장한다. 같은 구간이 이미 있으면 더한다. */
  saveHour(bucketStart: Date, stats: DbQueryStat[]): Promise<void>;
  aggregateByQuery(range: DbMetricRange): Promise<DbQueryAggregate[]>;
  aggregateByTime(
    range: DbMetricRange,
    interval: DbTimeInterval,
    queryId?: string,
  ): Promise<DbQueryAggregate[]>;
  /** `before`보다 오래된 1시간 구간을 하루(KST) 단위로 합친다. 합친 원본 행 수를 돌려준다. */
  rollUpToDaily(before: Date): Promise<number>;
}
