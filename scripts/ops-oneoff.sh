#!/usr/bin/env bash
# 읽기 전용: 앱 HTTP 504 조사 2차 (SELECT, 상태 조회만).
main() {
cd ~/doo_kbo_scraping_server || exit 1
q() {
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres \
    sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -P pager=off -X -q'
}
q <<'SQL'
SET TIME ZONE 'Asia/Seoul';
\echo === 504 by install / session
SELECT left(install_id::text,8) inst, left(session_id::text,8) sess, app_version, os_version, count(*), min(occurred_at), max(occurred_at)
FROM app_events WHERE event_type='error' AND params->>'statusCode'='504' GROUP BY 1,2,3,4 ORDER BY 6;
\echo === installs active 23:00-00:15 KST and their error counts
SELECT left(install_id::text,8) inst, app_version, os_version, count(*) events, count(*) FILTER (WHERE event_type='error') errors,
  count(DISTINCT session_id) sessions, min(occurred_at), max(occurred_at)
FROM app_events WHERE occurred_at >= '2026-12-02 23:00+09' AND occurred_at < '2026-12-03 00:15+09' GROUP BY 1,2,3 ORDER BY 7;
\echo === all events 00:06-00:10 KST
SELECT occurred_at, left(install_id::text,8) inst, event_type, name, route, params->>'path' path, params->>'message' msg
FROM app_events WHERE occurred_at >= '2026-12-03 00:06+09' AND occurred_at < '2026-12-03 00:10+09' ORDER BY occurred_at;
\echo === all events 23:09:30-23:11:30 KST other installs
SELECT occurred_at, left(install_id::text,8) inst, event_type, name, params->>'path' path
FROM app_events WHERE occurred_at >= '2026-12-02 23:09:30+09' AND occurred_at < '2026-12-02 23:11:30+09'
  AND install_id <> (SELECT install_id FROM app_events WHERE left(session_id::text,8)='361cc826' LIMIT 1) ORDER BY occurred_at;
\echo === 504 ever before (90 days)
SELECT date_trunc('day', occurred_at) d, app_version, count(*) FROM app_events WHERE event_type='error' AND params->>'statusCode' LIKE '5%' GROUP BY 1,2 ORDER BY 1;
SQL
echo "=== app keepAlive settings in image"
docker compose -f docker-compose.prod.yml exec -T app sh -c 'grep -rn "keepAliveTimeout\|headersTimeout" dist 2>/dev/null | head -5; node -v'
curl -s -o /dev/null -w 'health %{http_code} %{time_total}s\n' 'http://localhost:3651/games?limit=1'
}
main </dev/null
