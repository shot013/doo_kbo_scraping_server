#!/usr/bin/env bash
# One-off read-only (앱 Material 3 재디자인 근거): 화면 진입·누름 이벤트를 화면·이름별로 센다. 쓰기 없음, 외부 요청 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  cat > /tmp/m3usage.sql <<'SQL'
\pset pager off
SELECT MIN(occurred_at) AS first_event, MAX(occurred_at) AS last_event, COUNT(*) AS events, COUNT(DISTINCT install_id) AS installs FROM app_events;
SELECT app_version, COUNT(*) AS events, COUNT(DISTINCT install_id) AS installs FROM app_events WHERE occurred_at > now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC LIMIT 15;
-- 화면 진입: 최근 30일, 설치 수와 진입 수
SELECT route, COUNT(*) AS views, COUNT(DISTINCT install_id) AS installs, COUNT(DISTINCT session_id) AS sessions
FROM app_events WHERE event_type = 'screen' AND occurred_at > now() - interval '30 days'
GROUP BY 1 ORDER BY 2 DESC LIMIT 40;
-- 시즌 중(9~10월) 화면 진입: 남아 있으면
SELECT date_trunc('month', bucket_start) AS m, route, SUM(event_count) AS views
FROM app_event_metrics WHERE event_type = 'screen'
GROUP BY 1, 2 ORDER BY 1, 3 DESC;
-- 누름(action): 최근 30일
SELECT name, route, COUNT(*) AS taps, COUNT(DISTINCT install_id) AS installs
FROM app_events WHERE event_type = 'action' AND occurred_at > now() - interval '30 days'
GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 50;
-- 화면 이동: 어디서 어디로 (최근 30일 상위)
SELECT params->>'previousRoute' AS prev, route, COUNT(*) AS n
FROM app_events WHERE event_type = 'screen' AND occurred_at > now() - interval '30 days'
GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 30;
-- 세션당 본 화면 수
SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY c) AS median_screens, AVG(c)::numeric(6,2) AS avg_screens, COUNT(*) AS sessions
FROM (SELECT session_id, COUNT(*) c FROM app_events WHERE event_type='screen' AND occurred_at > now() - interval '30 days' AND session_id IS NOT NULL GROUP BY 1) s;
SQL
  docker compose -f docker-compose.prod.yml cp /tmp/m3usage.sql postgres:/tmp/m3usage.sql
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/m3usage.sql'
  docker compose -f docker-compose.prod.yml exec -T postgres rm -f /tmp/m3usage.sql
  rm -f /tmp/m3usage.sql
}
main </dev/null
