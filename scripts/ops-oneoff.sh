#!/usr/bin/env bash
# Read-only: DB 화면 "이닝별 점수 조회"(game_line_scores) 쿼리 통계와 실행 계획 확인.
main() {
cd ~/doo_kbo_scraping_server
git log --oneline -1
P() { docker compose -f docker-compose.prod.yml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -P pager=off -X' ; }
P <<'SQL'
\echo == 1. game_line_scores 쿼리 모양별 누적 (db_query_metrics)
SELECT q.query_id, q.first_seen_at, q.last_seen_at,
       SUM(m.calls) AS calls, ROUND(SUM(m.total_exec_ms)::numeric,1) AS total_ms,
       ROUND((SUM(m.total_exec_ms)/NULLIF(SUM(m.calls),0))::numeric,2) AS avg_ms,
       ROUND(MAX(m.max_exec_ms)::numeric,1) AS max_ms, SUM(m.row_count) AS rows,
       COUNT(*) AS buckets, MIN(m.bucket_start) AS first_bucket, MAX(m.bucket_start) AS last_bucket
FROM db_queries q LEFT JOIN db_query_metrics m ON m.query_id = q.query_id
WHERE q.query ILIKE '%game_line_scores%'
GROUP BY 1,2,3 ORDER BY total_ms DESC NULLS LAST;
\echo == 2. 쿼리 본문
SELECT query_id, LEFT(regexp_replace(query, '\s+', ' ', 'g'), 1500) AS query FROM db_queries WHERE query ILIKE '%game_line_scores%';
\echo == 3. 시간대별 (최근 48개)
SELECT m.bucket_start, m.bucket_minutes, m.query_id, m.calls, ROUND(m.total_exec_ms::numeric,1) total_ms, ROUND(m.max_exec_ms::numeric,1) max_ms, m.row_count
FROM db_query_metrics m JOIN db_queries q USING (query_id)
WHERE q.query ILIKE '%game_line_scores%' ORDER BY m.bucket_start DESC LIMIT 48;
\echo == 4. 지금 pg_stat_statements (아직 집계 전 구간)
SELECT queryid, calls, ROUND(total_exec_time::numeric,1) total_ms, ROUND(max_exec_time::numeric,1) max_ms, rows FROM pg_stat_statements WHERE query ILIKE '%game_line_scores%';
\echo == 5. 테이블 크기와 인덱스
SELECT COUNT(*) FROM game_line_scores;
SELECT pg_size_pretty(pg_total_relation_size('game_line_scores'));
SELECT indexname, indexdef FROM pg_indexes WHERE tablename IN ('game_line_scores','plate_appearances');
SELECT COUNT(*) AS pa_rows, pg_size_pretty(pg_total_relation_size('plate_appearances')) FROM plate_appearances;
\echo == 6. 앱 쿼리 실행 계획 (경기 하나)
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM game_line_scores WHERE game_id = (SELECT game_id FROM game_line_scores ORDER BY id DESC LIMIT 1) ORDER BY is_home ASC;
\echo == 7. DB 화면 전체 상위 10 (총 시간)
SELECT q.query_id, SUM(m.calls) calls, ROUND(SUM(m.total_exec_ms)::numeric,1) total_ms, ROUND(MAX(m.max_exec_ms)::numeric,1) max_ms, MAX(m.bucket_start) last_bucket, LEFT(regexp_replace(q.query, '\s+', ' ', 'g'), 120) q
FROM db_query_metrics m JOIN db_queries q USING (query_id) WHERE m.bucket_start > now() - interval '7 days'
GROUP BY q.query_id, q.query ORDER BY total_ms DESC LIMIT 10;
SQL
}
main </dev/null
