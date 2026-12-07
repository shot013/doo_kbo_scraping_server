main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
-- KAN-144: 운영 요청 지표의 메서드·라우트 목록(관리자 웹 기능 이름표 대조, HEAD 유무)
SELECT now() AT TIME ZONE 'Asia/Seoul' AS now_kst, min(bucket_start) AT TIME ZONE 'Asia/Seoul' AS first_bucket_kst FROM request_metrics;
SELECT method, route,
  sum(request_count) FILTER (WHERE bucket_start >= now() - interval '7 days') AS last7d,
  sum(request_count) AS all_time,
  max(bucket_start) AT TIME ZONE 'Asia/Seoul' AS last_kst
FROM request_metrics GROUP BY 1,2 ORDER BY 1,2;
SQL
}
main </dev/null
