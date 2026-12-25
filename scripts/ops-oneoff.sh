#!/usr/bin/env bash
# One-off read-only (앱 오류 api_error · addAttendance 원인): 오류 합계, 같은 시각 서버 응답·오류·경고 로그. 설치 id는 출력하지 않는다. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"' <<'SQL'
SELECT 'NOW', to_char(now(),'YYYY-MM-DD HH24:MI');
WITH e AS (SELECT session_id s, occurred_at t FROM app_events WHERE event_type='error' AND route='addAttendance' AND occurred_at >= now() - interval '10 days')
SELECT 'SESSION', CASE WHEN a.occurred_at < e.t THEN 'before' ELSE 'after' END, a.event_type, a.name, count(*) FROM app_events a JOIN e ON a.session_id=e.s WHERE a.event_type <> 'error' GROUP BY 2,3,4 ORDER BY 2 DESC,3,4;
WITH e AS (SELECT session_id s, occurred_at t FROM app_events WHERE event_type='error' AND route='addAttendance' AND occurred_at >= now() - interval '10 days')
SELECT 'SPAN', round(extract(epoch FROM max(e.t)-min(a.occurred_at))) AS sec_before, round(extract(epoch FROM max(a.occurred_at)-max(e.t))) AS sec_after FROM app_events a JOIN e ON a.session_id=e.s;
SELECT 'ALLERR', to_char(occurred_at,'MM-DD'), name, route, params->>'message', app_version, count(*) FROM app_events WHERE event_type='error' GROUP BY 2,3,4,5,6 ORDER BY 2;
SQL
  docker compose -f docker-compose.prod.yml logs --since 2026-12-23T21:25:00Z --until 2026-12-23T21:40:00Z --no-color app | tail -20
  uptime; free -m
}
main </dev/null
