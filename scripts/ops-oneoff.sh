#!/usr/bin/env bash
# One-off read-only (2026-12-17~ 날짜별 접속·이벤트·API 호출 합계): 합계 숫자만. 설치 id·질문 글은 출력하지 않음. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"' <<'SQL'
SELECT 'NOW', to_char(now(),'YYYY-MM-DD HH24:MI');
SELECT 'INSTALL', day, count(*) FROM app_daily_installs WHERE day >= '2026-12-17' GROUP BY 2 ORDER BY 2;
SELECT 'EVENT', occurred_at::date, event_type, count(*), count(DISTINCT install_id), max(to_char(created_at,'MM-DD HH24:MI')) FROM app_events WHERE occurred_at >= '2026-12-17' GROUP BY 2,3 ORDER BY 2,3;
SELECT 'EMETRIC', bucket_start::date, event_type, sum(event_count) FROM app_event_metrics WHERE bucket_start >= '2026-12-17' GROUP BY 2,3 ORDER BY 2,3;
SELECT 'VERSION', occurred_at::date, app_version, count(DISTINCT install_id) FROM app_events WHERE occurred_at >= '2026-12-27' GROUP BY 2,3 ORDER BY 2,3;
SELECT 'POST', bucket_start::date, method, route, status_code, via, sum(request_count) FROM request_metrics WHERE bucket_start >= '2026-12-17' AND route ~ 'app-events|action-logs' GROUP BY 2,3,4,5,6 ORDER BY 2,3,4,5,6;
SELECT 'APIDAY', bucket_start::date, via, CASE WHEN route LIKE '/admin%' THEN 'admin' ELSE 'app' END, status_code/100, sum(request_count) FROM request_metrics WHERE bucket_start >= '2026-12-17' GROUP BY 2,3,4,5 ORDER BY 2,3,4,5;
SELECT 'APIHOUR', to_char(bucket_start,'MM-DD HH24'), via, sum(request_count) FROM request_metrics WHERE bucket_start >= '2026-12-30' AND route NOT LIKE '/admin%' GROUP BY 2,3 ORDER BY 2,3;
SELECT 'ROUTE', bucket_start::date, method, route, via, sum(request_count) FROM request_metrics WHERE bucket_start >= '2026-12-30' AND route NOT LIKE '/admin%' GROUP BY 2,3,4,5 ORDER BY 2, 6 DESC;
SQL
  docker compose -f docker-compose.prod.yml ps --format '{{.Service}} {{.Status}}'
  echo "err lines 72h by module:"
  docker compose -f docker-compose.prod.yml logs --since 72h --no-color app | grep -E ' (ERROR|WARN) ' | grep -oE '(ERROR|WARN) .*\[[A-Za-z]+\]' | sort | uniq -c
}
main </dev/null
