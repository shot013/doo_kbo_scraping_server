import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  DbMetricRange,
  DbMetricsRepository,
  DbQueryAggregate,
  DbQueryStat,
  DbTimeInterval,
} from '../../domain/repositories/db-metrics.repository';

const ONE_HOUR_MINUTES = 60;
const ONE_DAY_MINUTES = 1440;
const MAX_QUERY_LENGTH = 10_000;
const CURRENT_DB_OID = `(SELECT oid FROM pg_database WHERE datname = current_database())`;

/*
 * 앱 기능이 아닌 쿼리는 지표에서 뺀다: DB 지표 모듈이 자기 테이블을 읽고 쓰는 쿼리,
 * pg_stat_statements 자체, 시스템 카탈로그 조회(배포 때 pg_dump 백업, 마이그레이션, 확장 점검),
 * pg_dump가 시퀀스마다 읽는 last_value, TypeORM 마이그레이션 러너의 migrations 테이블·버전·스키마 조회.
 * 이름이 따옴표로 감싸이거나(`"information_schema"."tables"`) 접미사가 붙는 경우(`db_query_metrics_id_seq`)도 잡는다.
 * 수집할 때와 조회할 때 같은 조건을 써서, 조건이 생기기 전에 쌓인 행도 화면에 나오지 않게 한다.
 */
export function appQueryFilterSql(column: string): string {
  return `NOT (
    ${column} ILIKE '%pg_stat_statements%'
    OR ${column} ~* '\\m(db_queries|db_query_metrics)'
    OR ${column} ~* '\\m(from|join)\\s+(pg_catalog\\.)?pg_[a-z_]+'
    OR ${column} ~* '\\m(pg_catalog|information_schema)"?\\.'
    OR ${column} ~* '\\mlast_value\\s*,\\s*is_called\\s+from\\M'
    OR ${column} ~* '\\m(from|into)\\s+"?migrations\\M'
    OR ${column} ~* '^\\s*select\\s+(\\*\\s+from\\s+)?(version|current_schema)\\(\\)\\s*$'
  )`;
}

const ON_CONFLICT_SQL = `
  ON CONFLICT (bucket_start, bucket_minutes, query_id)
  DO UPDATE SET
    calls = db_query_metrics.calls + EXCLUDED.calls,
    total_exec_ms = db_query_metrics.total_exec_ms + EXCLUDED.total_exec_ms,
    max_exec_ms = GREATEST(db_query_metrics.max_exec_ms, EXCLUDED.max_exec_ms),
    row_count = db_query_metrics.row_count + EXCLUDED.row_count`;

type Row = Record<string, string | number | Date | boolean | null>;

function num(value: Row[string] | undefined): number {
  if (value === null || value === undefined) return 0;
  return Number(value);
}

@Injectable()
export class DbMetricsRepositoryImpl implements DbMetricsRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async isEnabled(): Promise<boolean> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements')
         AND current_setting('shared_preload_libraries') LIKE '%pg_stat_statements%' AS enabled`,
    );
    return rows[0]?.enabled === true;
  }

  async readAndResetStats(): Promise<DbQueryStat[]> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT s.queryid::text AS query_id,
              MIN(s.query) AS query,
              SUM(s.calls)::bigint AS calls,
              SUM(s.total_exec_time) AS total_ms,
              MAX(s.max_exec_time) AS max_ms,
              SUM(s.rows)::bigint AS row_count
       FROM pg_stat_statements s
       WHERE s.dbid = ${CURRENT_DB_OID}
         AND s.queryid IS NOT NULL
         AND s.calls > 0
         AND ${appQueryFilterSql('s.query')}
       GROUP BY s.queryid`,
    );
    await this.dataSource.query(
      `SELECT pg_stat_statements_reset(0, ${CURRENT_DB_OID}, 0)`,
    );
    return rows.map((row) => ({
      queryId: String(row.query_id),
      query: String(row.query ?? '').slice(0, MAX_QUERY_LENGTH),
      calls: num(row.calls),
      totalMs: num(row.total_ms),
      maxMs: num(row.max_ms),
      rows: num(row.row_count),
    }));
  }

  async saveHour(bucketStart: Date, stats: DbQueryStat[]): Promise<void> {
    if (stats.length === 0) return;
    // 행 수와 무관하게 SQL 모양이 하나가 되도록 배열로 넘긴다. VALUES를 행 수만큼 늘이면
    // pg_stat_statements에 행 수마다 다른 쿼리로 잡혀 추적 칸(500개)을 차지한다.
    const ids = stats.map((s) => s.queryId);
    await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO db_queries (query_id, query, first_seen_at, last_seen_at)
         SELECT u.query_id, u.query, $1, $1
         FROM unnest($2::bigint[], $3::text[]) AS u(query_id, query)
         ON CONFLICT (query_id) DO UPDATE SET
           query = EXCLUDED.query,
           last_seen_at = GREATEST(db_queries.last_seen_at, EXCLUDED.last_seen_at)`,
        [bucketStart, ids, stats.map((s) => s.query)],
      );
      await manager.query(
        `INSERT INTO db_query_metrics
           (bucket_start, bucket_minutes, query_id, calls, total_exec_ms, max_exec_ms, row_count)
         SELECT $1, ${ONE_HOUR_MINUTES}, u.query_id, u.calls, u.total_ms, u.max_ms, u.row_count
         FROM unnest($2::bigint[], $3::bigint[], $4::float8[], $5::float8[], $6::bigint[])
           AS u(query_id, calls, total_ms, max_ms, row_count)
         ${ON_CONFLICT_SQL}`,
        [
          bucketStart,
          ids,
          stats.map((s) => s.calls),
          stats.map((s) => s.totalMs),
          stats.map((s) => s.maxMs),
          stats.map((s) => s.rows),
        ],
      );
    });
  }

  async aggregateByQuery(range: DbMetricRange): Promise<DbQueryAggregate[]> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT m.query_id::text AS query_id,
              q.query,
              SUM(m.calls)::bigint AS calls,
              SUM(m.total_exec_ms) AS total_ms,
              MAX(m.max_exec_ms) AS max_ms
       FROM db_query_metrics m
       JOIN db_queries q ON q.query_id = m.query_id
       WHERE m.bucket_start >= $1 AND m.bucket_start < $2
         AND ${appQueryFilterSql('q.query')}
       GROUP BY m.query_id, q.query`,
      [range.from, range.to],
    );
    return rows.map((row) => ({
      queryId: String(row.query_id),
      query: String(row.query ?? ''),
      calls: num(row.calls),
      totalMs: num(row.total_ms),
      maxMs: row.max_ms === null ? null : num(row.max_ms),
    }));
  }

  async aggregateByTime(
    range: DbMetricRange,
    interval: DbTimeInterval,
    queryId?: string,
  ): Promise<DbQueryAggregate[]> {
    const unit = interval === 'day' ? 'day' : 'hour';
    const params: unknown[] = [range.from, range.to];
    let where = `m.bucket_start >= $1 AND m.bucket_start < $2 AND ${appQueryFilterSql('q.query')}`;
    if (queryId !== undefined) {
      params.push(queryId);
      where += ` AND m.query_id = $${params.length}::bigint`;
    }
    const rows: Row[] = await this.dataSource.query(
      `SELECT (date_trunc('${unit}', m.bucket_start AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul') AS time,
              SUM(m.calls)::bigint AS calls,
              SUM(m.total_exec_ms) AS total_ms,
              MAX(m.max_exec_ms) AS max_ms
       FROM db_query_metrics m
       JOIN db_queries q ON q.query_id = m.query_id
       WHERE ${where}
       GROUP BY 1
       ORDER BY 1`,
      params,
    );
    return rows.map((row) => ({
      time: new Date(row.time as Date),
      calls: num(row.calls),
      totalMs: num(row.total_ms),
      maxMs: row.max_ms === null ? null : num(row.max_ms),
    }));
  }

  async rollUpToDaily(before: Date): Promise<number> {
    const day = `(date_trunc('day', bucket_start AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul')`;
    const rows: Row[] = await this.dataSource.query(
      `WITH old AS (
         DELETE FROM db_query_metrics
         WHERE bucket_minutes = ${ONE_HOUR_MINUTES} AND bucket_start < $1
         RETURNING bucket_start, query_id, calls, total_exec_ms, max_exec_ms, row_count
       ),
       ins AS (
         INSERT INTO db_query_metrics
           (bucket_start, bucket_minutes, query_id, calls, total_exec_ms, max_exec_ms, row_count)
         SELECT ${day}, ${ONE_DAY_MINUTES}, query_id,
                SUM(calls), SUM(total_exec_ms), MAX(max_exec_ms), SUM(row_count)
         FROM old
         GROUP BY 1, 3
         ${ON_CONFLICT_SQL}
         RETURNING 1
       )
       SELECT (SELECT COUNT(*) FROM old)::int AS n, (SELECT COUNT(*) FROM ins)::int AS inserted`,
      [before],
    );
    return num(rows[0]?.n);
  }
}
