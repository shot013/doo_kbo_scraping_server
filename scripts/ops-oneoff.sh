#!/usr/bin/env bash
# One-off read-only (2026-12-26~ 시간대별 전송·앱 시작 합계): 합계 숫자만. 설치 id·IP는 출력하지 않음. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"' <<'SQL'
SELECT 'NOW', to_char(now(),'YYYY-MM-DD HH24:MI');
SELECT 'HOUR', to_char(bucket_start,'MM-DD HH24') h, sum(request_count) FILTER (WHERE route='/app-events') post, sum(request_count) FILTER (WHERE route='/app-notices/active') notice, sum(request_count) FILTER (WHERE route='/players') players, sum(request_count) FILTER (WHERE route LIKE '/ask%') ask, sum(request_count) FILTER (WHERE route NOT LIKE '/admin%') app, sum(request_count) FILTER (WHERE route LIKE '/admin%') admin FROM request_metrics WHERE bucket_start >= '2026-12-26' AND via='cloudfront' GROUP BY 2 ORDER BY 2;
SELECT 'DAYN', bucket_start::date, sum(request_count) FILTER (WHERE route='/app-events') post, sum(request_count) FILTER (WHERE route='/app-notices/active') notice FROM request_metrics WHERE bucket_start >= '2026-12-10' AND via='cloudfront' GROUP BY 2 ORDER BY 2;
SELECT 'IDGAP', created_at::date, count(*), max(id)-min(id)+1, min(id), max(id) FROM app_events WHERE created_at >= '2026-12-24' GROUP BY 2 ORDER BY 2;
SELECT 'SEQ', last_value FROM app_events_id_seq;
SELECT 'STORED', to_char(created_at,'MM-DD HH24'), count(*), count(DISTINCT install_id), count(DISTINCT created_at), min(to_char(occurred_at,'MM-DD HH24:MI')), max(to_char(occurred_at,'MM-DD HH24:MI')) FROM app_events WHERE created_at >= '2026-12-26' GROUP BY 2 ORDER BY 2;
SQL
}
main </dev/null
