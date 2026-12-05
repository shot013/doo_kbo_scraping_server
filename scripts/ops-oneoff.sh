main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT now() AT TIME ZONE 'Asia/Seoul' AS now_kst;
-- 12/03 21:00 KST 이후 1시간 구간 요청 전부 (via별)
SELECT to_char(bucket_start AT TIME ZONE 'Asia/Seoul','MM-DD HH24') AS kst_hour, method, route, status_code, via, request_count, max_duration_ms
FROM request_metrics WHERE bucket_minutes = 60 AND bucket_start >= '2026-12-03 12:00+00' ORDER BY bucket_start, route, via;
-- 하루 구간 via별 앱 API 합계 (최근 10일)
SELECT (bucket_start AT TIME ZONE 'Asia/Seoul')::date AS kst_day, bucket_minutes, via, sum(request_count) FILTER (WHERE route = '/games') AS games, sum(request_count) FILTER (WHERE route = '/app-events') AS app_events, sum(request_count) AS all_reqs
FROM request_metrics WHERE bucket_start >= now() - interval '10 days' GROUP BY 1,2,3 ORDER BY 1 DESC,2,3;
-- /app-events 수신 오류
SELECT occurred_at AT TIME ZONE 'Asia/Seoul' AS kst, method, path, status_code, via, left(message,200) FROM server_error_logs WHERE path LIKE '/app-events%' ORDER BY occurred_at DESC LIMIT 20;
SELECT occurred_at AT TIME ZONE 'Asia/Seoul' AS kst, method, path, status_code, via, left(message,120) FROM server_error_logs WHERE occurred_at >= '2026-12-03 12:00+00' ORDER BY occurred_at DESC LIMIT 30;
-- 앱 원본 기록 마지막 시각·버전별
SELECT max(occurred_at) AT TIME ZONE 'Asia/Seoul' AS last_event_kst, max(created_at) AT TIME ZONE 'Asia/Seoul' AS last_received_kst FROM app_events;
SELECT app_version, platform, count(*), max(occurred_at) AT TIME ZONE 'Asia/Seoul' AS last_kst FROM app_events GROUP BY 1,2 ORDER BY 4 DESC;
SQL
  echo '--- 앱 컨테이너 기동 시각'
  docker inspect -f '{{.State.StartedAt}}' "$(docker compose -f docker-compose.prod.yml ps -q app)"
  echo '--- 오늘 app 로그에서 games/app-events 언급 (05:00~05:40 UTC)'
  docker compose -f docker-compose.prod.yml logs --since 2026-12-05T04:50:00Z --until 2026-12-05T05:40:00Z --no-color app 2>/dev/null | grep -iE 'games|app-events|error|warn' | tail -40
}
main </dev/null
