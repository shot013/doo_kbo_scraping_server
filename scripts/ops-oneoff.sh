main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT now() AT TIME ZONE 'Asia/Seoul' AS now_kst;
SELECT count(*) AS events, count(DISTINCT install_id) AS installs, count(*) FILTER (WHERE install_id IS NULL) AS no_install, min(occurred_at) AS first_at, max(occurred_at) AS last_at FROM app_events;
SELECT (occurred_at AT TIME ZONE 'Asia/Seoul')::date AS kst_day, count(*) AS events, count(DISTINCT install_id) AS installs FROM app_events GROUP BY 1 ORDER BY 1 DESC LIMIT 14;
SELECT install_id, count(*) AS n FROM app_events WHERE install_id IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 5;
SELECT count(*) AS rows, count(DISTINCT install_id) AS installs, min(day), max(day) FROM app_daily_installs;
SELECT relname, n_live_tup, seq_scan, idx_scan, pg_size_pretty(pg_total_relation_size(relid)) AS total FROM pg_stat_user_tables WHERE relname IN ('app_events','app_daily_installs','app_event_metrics');
SELECT indexname, indexdef FROM pg_indexes WHERE tablename IN ('app_events','app_daily_installs');
EXPLAIN (ANALYZE, BUFFERS) SELECT id FROM app_events WHERE install_id = (SELECT install_id FROM app_events WHERE install_id IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC LIMIT 1) AND occurred_at >= now() - interval '90 days' ORDER BY occurred_at DESC, id DESC LIMIT 101;
EXPLAIN (ANALYZE, BUFFERS) SELECT install_id, max(occurred_at) FROM app_events WHERE install_id IS NOT NULL GROUP BY 1;
SQL
  free -m
}
main </dev/null
