import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  emptyHistogram,
  LATENCY_BUCKET_COUNT,
} from '../../domain/latency-histogram';
import type { MetricScope } from '../../domain/request-category';
import {
  MetricRange,
  RequestMetricAggregate,
  RequestMetricBucket,
  RequestMetricQuery,
  RequestVia,
  ServerErrorLog,
  ServerErrorLogInput,
  ServerMetricsRepository,
} from '../../domain/repositories/server-metrics.repository';
import { RequestMetricOrmEntity } from '../orm/request-metric.orm-entity';
import { ServerErrorLogOrmEntity } from '../orm/server-error-log.orm-entity';
import {
  appOnlyCondition,
  namedBinder,
  positionalBinder,
} from './app-scope.sql';

const ONE_HOUR_MINUTES = 60;
const ONE_DAY_MINUTES = 1440;
const UPSERT_CHUNK = 500;

const MERGE_BUCKETS_SQL = `ARRAY(
  SELECT COALESCE(a, 0) + COALESCE(b, 0)
  FROM unnest(request_metrics.duration_buckets, EXCLUDED.duration_buckets)
    WITH ORDINALITY AS u(a, b, i)
  ORDER BY i
)`;

const ON_CONFLICT_SQL = `
  ON CONFLICT (bucket_start, bucket_minutes, method, route, status_code, via)
  DO UPDATE SET
    request_count = request_metrics.request_count + EXCLUDED.request_count,
    total_duration_ms = request_metrics.total_duration_ms + EXCLUDED.total_duration_ms,
    max_duration_ms = GREATEST(request_metrics.max_duration_ms, EXCLUDED.max_duration_ms),
    duration_buckets = ${MERGE_BUCKETS_SQL}`;

type Row = Record<string, string | number | Date | null>;

function num(value: string | number | Date | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return Number(value);
}

@Injectable()
export class ServerMetricsRepositoryImpl implements ServerMetricsRepository {
  constructor(
    @InjectRepository(RequestMetricOrmEntity)
    private readonly metricRepository: Repository<RequestMetricOrmEntity>,
    @InjectRepository(ServerErrorLogOrmEntity)
    private readonly errorRepository: Repository<ServerErrorLogOrmEntity>,
  ) {}

  async upsertBuckets(buckets: RequestMetricBucket[]): Promise<void> {
    for (let start = 0; start < buckets.length; start += UPSERT_CHUNK) {
      const chunk = buckets.slice(start, start + UPSERT_CHUNK);
      const params: unknown[] = [];
      const values = chunk.map((b) => {
        const base = params.length;
        params.push(
          b.bucketStart,
          b.method,
          b.route,
          b.statusCode,
          b.via,
          b.requestCount,
          Math.round(b.totalDurationMs),
          Math.round(b.maxDurationMs),
          b.durationBuckets,
        );
        const p = (n: number) => `$${base + n}`;
        return `(${p(1)}, ${ONE_HOUR_MINUTES}, ${p(2)}, ${p(3)}, ${p(4)}, ${p(5)}, ${p(6)}, ${p(7)}, ${p(8)}, ${p(9)}::int[])`;
      });
      await this.metricRepository.query(
        `INSERT INTO request_metrics
          (bucket_start, bucket_minutes, method, route, status_code, via,
           request_count, total_duration_ms, max_duration_ms, duration_buckets)
         VALUES ${values.join(', ')}
         ${ON_CONFLICT_SQL}`,
        params,
      );
    }
  }

  async insertErrors(errors: ServerErrorLogInput[]): Promise<void> {
    if (errors.length === 0) return;
    await this.errorRepository.insert(
      errors.map((e) => Object.assign(new ServerErrorLogOrmEntity(), e)),
    );
  }

  async aggregate(
    query: RequestMetricQuery,
  ): Promise<RequestMetricAggregate[]> {
    const interval = query.interval === 'day' ? 'day' : 'hour';
    const timeExpr = `(date_trunc('${interval}', bucket_start AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul')`;
    const keys: string[] = {
      total: [],
      endpoint: ['method', 'route'],
      time: [`${timeExpr} AS time`],
      'time-status': [`${timeExpr} AS time`, 'status_code'],
    }[query.groupBy];

    const params: unknown[] = [query.from, query.to];
    let where = 'bucket_start >= $1 AND bucket_start < $2';
    if (query.method) {
      params.push(query.method);
      where += ` AND method = $${params.length}`;
    }
    if (query.route) {
      params.push(query.route);
      where += ` AND route = $${params.length}`;
    }
    if (query.scope === 'app') {
      where += ` AND ${appOnlyCondition(positionalBinder(params))}`;
    }

    const keySelect = keys.length > 0 ? `${keys.join(', ')}, ` : '';
    const groupKeys = keys.map((_, i) => String(i + 1));
    const mainGroup =
      groupKeys.length > 0 ? `GROUP BY ${groupKeys.join(', ')}` : '';

    const mainRows: Row[] = await this.metricRepository.query(
      `SELECT ${keySelect}
         SUM(request_count) AS request_count,
         SUM(request_count) FILTER (WHERE status_code BETWEEN 400 AND 499) AS client_error_count,
         SUM(request_count) FILTER (WHERE status_code >= 500) AS server_error_count,
         SUM(total_duration_ms) AS total_duration_ms,
         MAX(max_duration_ms) AS max_duration_ms,
         SUM(request_count) FILTER (WHERE via = 'direct') AS direct_count,
         SUM(request_count) FILTER (WHERE via = 'cloudfront') AS cloudfront_count
       FROM request_metrics
       WHERE ${where}
       ${mainGroup}`,
      params,
    );

    const histRows: Row[] = await this.metricRepository.query(
      `SELECT ${keySelect} u.ord::int AS ord, SUM(u.b) AS n
       FROM request_metrics, unnest(duration_buckets) WITH ORDINALITY AS u(b, ord)
       WHERE ${where}
       GROUP BY ${[...groupKeys, String(keys.length + 1)].join(', ')}`,
      params,
    );

    const keyOf = (row: Row): string =>
      JSON.stringify([
        row.method ?? null,
        row.route ?? null,
        row.time instanceof Date ? row.time.toISOString() : (row.time ?? null),
        row.status_code ?? null,
      ]);

    const histograms = new Map<string, number[]>();
    for (const row of histRows) {
      const key = keyOf(row);
      const hist = histograms.get(key) ?? emptyHistogram();
      const index = num(row.ord) - 1;
      if (index >= 0 && index < LATENCY_BUCKET_COUNT) hist[index] = num(row.n);
      histograms.set(key, hist);
    }

    return mainRows
      .filter((row) => num(row.request_count) > 0)
      .map((row) => ({
        method: row.method !== undefined ? String(row.method) : undefined,
        route: row.route !== undefined ? String(row.route) : undefined,
        time: row.time !== undefined ? new Date(row.time as Date) : undefined,
        statusCode:
          row.status_code !== undefined ? num(row.status_code) : undefined,
        requestCount: num(row.request_count),
        clientErrorCount: num(row.client_error_count),
        serverErrorCount: num(row.server_error_count),
        totalDurationMs: num(row.total_duration_ms),
        maxDurationMs:
          row.max_duration_ms === null ? null : num(row.max_duration_ms),
        directCount: num(row.direct_count),
        cloudfrontCount: num(row.cloudfront_count),
        durationBuckets: histograms.get(keyOf(row)) ?? emptyHistogram(),
      }));
  }

  async findErrors(
    range: MetricRange,
    skip: number,
    take: number,
    scope: MetricScope = 'all',
  ): Promise<[ServerErrorLog[], number]> {
    const builder = this.errorRepository
      .createQueryBuilder('e')
      .where('e.occurredAt >= :from AND e.occurredAt < :to', range);
    if (scope === 'app') {
      const params: Record<string, string> = {};
      const condition = appOnlyCondition(namedBinder(params), {
        method: 'e.method',
        route: 'e.route',
      });
      builder.andWhere(condition, params);
    }
    const [rows, total] = await builder
      .orderBy('e.occurredAt', 'DESC')
      .addOrderBy('e.id', 'DESC')
      .skip(skip)
      .take(take)
      .getManyAndCount();
    return [rows.map((row) => this.toDomainError(row)), total];
  }

  async rollUpToDaily(before: Date): Promise<number> {
    const day = `(date_trunc('day', bucket_start AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul')`;
    const rows: Row[] = await this.metricRepository.query(
      `WITH old AS (
         DELETE FROM request_metrics
         -- 1시간보다 짧은 구간(배포 직전 옛 버전이 쓴 5분 행)도 함께 합친다.
         WHERE bucket_minutes < ${ONE_DAY_MINUTES} AND bucket_start < $1
         RETURNING bucket_start, method, route, status_code, via,
                   request_count, total_duration_ms, max_duration_ms, duration_buckets
       ),
       k AS (
         SELECT ${day} AS day, method, route, status_code, via,
                request_count, total_duration_ms, max_duration_ms, duration_buckets
         FROM old
       ),
       agg AS (
         SELECT day, method, route, status_code, via,
                SUM(request_count)::int AS request_count,
                SUM(total_duration_ms)::bigint AS total_duration_ms,
                MAX(max_duration_ms) AS max_duration_ms
         FROM k GROUP BY 1, 2, 3, 4, 5
       ),
       hist AS (
         SELECT day, method, route, status_code, via, array_agg(s ORDER BY ord) AS duration_buckets
         FROM (
           SELECT day, method, route, status_code, via, u.ord, SUM(u.b)::int AS s
           FROM k, unnest(duration_buckets) WITH ORDINALITY AS u(b, ord)
           GROUP BY 1, 2, 3, 4, 5, 6
         ) x
         GROUP BY 1, 2, 3, 4, 5
       ),
       ins AS (
         INSERT INTO request_metrics
           (bucket_start, bucket_minutes, method, route, status_code, via,
            request_count, total_duration_ms, max_duration_ms, duration_buckets)
         SELECT agg.day, ${ONE_DAY_MINUTES}, agg.method, agg.route, agg.status_code, agg.via,
                agg.request_count, agg.total_duration_ms, agg.max_duration_ms, hist.duration_buckets
         FROM agg JOIN hist USING (day, method, route, status_code, via)
         ${ON_CONFLICT_SQL}
         RETURNING 1
       )
       SELECT (SELECT COUNT(*) FROM old)::int AS n, (SELECT COUNT(*) FROM ins)::int AS inserted`,
      [before],
    );
    return num(rows[0]?.n);
  }

  async deleteErrorsBefore(before: Date): Promise<number> {
    const result = await this.errorRepository
      .createQueryBuilder()
      .delete()
      .where('occurred_at < :before', { before })
      .execute();
    return result.affected ?? 0;
  }

  private toDomainError(row: ServerErrorLogOrmEntity): ServerErrorLog {
    return {
      id: row.id,
      occurredAt: row.occurredAt,
      method: row.method,
      route: row.route,
      path: row.path,
      statusCode: row.statusCode,
      message: row.message,
      via: row.via as RequestVia,
    };
  }
}
