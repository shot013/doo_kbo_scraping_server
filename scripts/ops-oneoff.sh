#!/usr/bin/env bash
# 읽기 전용: 2026-12-03 00:07 KST 앱 홈 HTTP 504 조사 (SELECT, 로그, 상태 조회만).
main() {
cd ~/doo_kbo_scraping_server || exit 1
q() {
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres \
    sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -P pager=off -X -q'
}
q <<'SQL'
SET TIME ZONE 'Asia/Seoul';
\echo === error events since 2026-12-02 00:00 KST
SELECT occurred_at, created_at, name, route, params, app_version, os_version, left(session_id::text,8) sess
FROM app_events WHERE event_type='error' AND occurred_at >= '2026-12-02 00:00+09' ORDER BY occurred_at;
\echo === same session events around the 504
SELECT occurred_at, event_type, name, route, params
FROM app_events WHERE session_id IN (
  SELECT session_id FROM app_events WHERE event_type='error' AND params::text LIKE '%504%' AND occurred_at >= '2026-12-02 23:00+09')
ORDER BY occurred_at LIMIT 80;
\echo === request_metrics 2026-12-02 22:00 ~ 2026-12-03 02:00 KST (hourly)
SELECT bucket_start, method, route, status_code, via, request_count, round(total_duration_ms::numeric/request_count) avg_ms, max_duration_ms
FROM request_metrics WHERE bucket_minutes=60 AND bucket_start >= '2026-12-02 22:00+09' AND bucket_start < '2026-12-03 02:00+09'
ORDER BY bucket_start, route, status_code;
\echo === 5xx or max>=5000ms in last 3 days
SELECT bucket_start, method, route, status_code, via, request_count, max_duration_ms
FROM request_metrics WHERE bucket_minutes=60 AND bucket_start >= now()-interval '3 days' AND (status_code>=500 OR max_duration_ms>=5000)
ORDER BY bucket_start;
\echo === server_error_logs since 2026-12-02 22:00 KST
SELECT * FROM server_error_logs WHERE created_at >= '2026-12-02 22:00+09' ORDER BY created_at LIMIT 30;
SQL
echo "=== containers"
for c in $(docker compose -f docker-compose.prod.yml ps -q); do docker inspect -f '{{.Name}} started={{.State.StartedAt}} restarts={{.RestartCount}} oom={{.State.OOMKilled}}' "$c"; done
echo "=== uptime / mem"
uptime; free -m; ps -o pid,rss,etime,comm -C dockerd,node,postgres,chrome,chromium 2>/dev/null | head -20
echo "=== kernel OOM / net 2026-12-02 14:00-16:30 UTC"
sudo journalctl -k --since '2026-12-02 14:00' --until '2026-12-02 16:30' --no-pager 2>/dev/null | grep -iE 'oom|killed|out of memory|nf_conntrack|eth0' | head -20
echo "=== docker daemon log 14:50-15:30 UTC"
sudo journalctl -u docker --since '2026-12-02 14:50' --until '2026-12-02 15:30' --no-pager 2>/dev/null | tail -30
echo "=== app log 14:55-15:20 UTC"
docker compose -f docker-compose.prod.yml logs --since '2026-12-02T14:55:00Z' --until '2026-12-02T15:20:00Z' --no-color --timestamps app | tail -80
curl -s -o /dev/null -w 'health %{http_code} %{time_total}s\n' 'http://localhost:3651/games?limit=1'
}
main </dev/null
