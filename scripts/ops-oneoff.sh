main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT now() AT TIME ZONE 'Asia/Seoul' AS now_kst;
SELECT 'app_events' t, max(occurred_at) AT TIME ZONE 'Asia/Seoul' AS last_occurred_kst, max(received_at) AT TIME ZONE 'Asia/Seoul' AS last_received_kst, count(*) FROM app_events;
SELECT 'metrics' t, max(bucket_start) AT TIME ZONE 'Asia/Seoul' AS last_bucket_kst, count(*) FROM app_event_metrics;
SELECT date_trunc('hour', occurred_at AT TIME ZONE 'Asia/Seoul') AS kst_hour, event_type, count(*) FROM app_events WHERE occurred_at > now() - interval '36 hours' GROUP BY 1,2 ORDER BY 1 DESC,2 LIMIT 80;
SELECT bucket_start AT TIME ZONE 'Asia/Seoul' AS kst_bucket, event_type, sum(event_count) FROM app_event_metrics WHERE bucket_start > now() - interval '36 hours' GROUP BY 1,2 ORDER BY 1 DESC,2 LIMIT 80;
SELECT day, count(*) FROM app_daily_installs WHERE day > current_date - 5 GROUP BY 1 ORDER BY 1 DESC;
SQL
  echo "== app logs since 24h (app-metrics/app-events/warn)"
  docker compose -f docker-compose.prod.yml logs --since 24h --no-color app | grep -i 'appmetrics\|app-events\|app_events\|AppEvents\|flush' | tail -20
  echo "== POST /app-events status counts (nginx/app logs) since 24h"
  docker compose -f docker-compose.prod.yml logs --since 24h --no-color app | grep -c 'app-events' || true
}
main </dev/null
