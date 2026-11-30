import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 요청 지표 저장 단위를 5분에서 1시간으로 바꾼다 (KAN-40).
 * 이미 쌓인 5분 행(bucket_minutes = 5)을 같은 키의 1시간 행(60)으로 합친다.
 * KST는 UTC+9로 시 경계가 같으므로 UTC 기준 date_trunc('hour')를 쓴다.
 * 배포 중 옛 버전이 마지막으로 쓰는 5분 행은 조회에 그대로 합산되고, 90일 뒤 하루 단위 정리에 함께 합쳐진다.
 */
export class RollUpRequestMetricsToHourly1788900000000
  implements MigrationInterface
{
  name = 'RollUpRequestMetricsToHourly1788900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      WITH old AS (
        DELETE FROM request_metrics
        WHERE bucket_minutes = 5
        RETURNING bucket_start, method, route, status_code, via,
                  request_count, total_duration_ms, max_duration_ms, duration_buckets
      ),
      k AS (
        SELECT date_trunc('hour', bucket_start) AS hour, method, route, status_code, via,
               request_count, total_duration_ms, max_duration_ms, duration_buckets
        FROM old
      ),
      agg AS (
        SELECT hour, method, route, status_code, via,
               SUM(request_count)::int AS request_count,
               SUM(total_duration_ms)::bigint AS total_duration_ms,
               MAX(max_duration_ms) AS max_duration_ms
        FROM k GROUP BY 1, 2, 3, 4, 5
      ),
      hist AS (
        SELECT hour, method, route, status_code, via, array_agg(s ORDER BY ord) AS duration_buckets
        FROM (
          SELECT hour, method, route, status_code, via, u.ord, SUM(u.b)::int AS s
          FROM k, unnest(duration_buckets) WITH ORDINALITY AS u(b, ord)
          GROUP BY 1, 2, 3, 4, 5, 6
        ) x
        GROUP BY 1, 2, 3, 4, 5
      )
      INSERT INTO request_metrics
        (bucket_start, bucket_minutes, method, route, status_code, via,
         request_count, total_duration_ms, max_duration_ms, duration_buckets)
      SELECT agg.hour, 60, agg.method, agg.route, agg.status_code, agg.via,
             agg.request_count, agg.total_duration_ms, agg.max_duration_ms, hist.duration_buckets
      FROM agg JOIN hist USING (hour, method, route, status_code, via)
      ON CONFLICT (bucket_start, bucket_minutes, method, route, status_code, via)
      DO UPDATE SET
        request_count = request_metrics.request_count + EXCLUDED.request_count,
        total_duration_ms = request_metrics.total_duration_ms + EXCLUDED.total_duration_ms,
        max_duration_ms = GREATEST(request_metrics.max_duration_ms, EXCLUDED.max_duration_ms),
        duration_buckets = ARRAY(
          SELECT COALESCE(a, 0) + COALESCE(b, 0)
          FROM unnest(request_metrics.duration_buckets, EXCLUDED.duration_buckets)
            WITH ORDINALITY AS u(a, b, i)
          ORDER BY i
        )
    `);
  }

  public async down(): Promise<void> {
    // 합친 5분 행은 되살릴 수 없다. 되돌린 코드는 1시간 행도 그대로 조회한다.
  }
}
