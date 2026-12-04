main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT now() AT TIME ZONE 'Asia/Seoul' AS now_kst;
SELECT date_trunc('hour', bucket_start AT TIME ZONE 'Asia/Seoul') AS kst_hour, via, sum(request_count) AS app_like_requests FROM request_metrics WHERE bucket_start > now() - interval '30 hours' AND route NOT LIKE '/admin%' AND route NOT LIKE '/scrape%' GROUP BY 1,2 ORDER BY 1 DESC, 2 LIMIT 60;
SELECT bucket_start AT TIME ZONE 'Asia/Seoul' AS kst, method, route, status_code, via, request_count FROM request_metrics WHERE route LIKE '%app-events%' AND bucket_start > now() - interval '30 hours' ORDER BY 1 DESC LIMIT 30;
SELECT bucket_start AT TIME ZONE 'Asia/Seoul' AS kst, method, route, status_code, via, request_count FROM request_metrics WHERE bucket_start >= date_trunc('day', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul' AND route NOT LIKE '/admin%' ORDER BY 1 DESC LIMIT 40;
SQL
}
main </dev/null
