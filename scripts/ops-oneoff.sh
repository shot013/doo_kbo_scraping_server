#!/usr/bin/env bash
# One-off read-only (앱 오류 api_error · addAttendance 원인): 오류 합계, 같은 시각 서버 응답·오류·경고 로그. 설치 id는 출력하지 않는다. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"' <<'SQL'
SELECT 'NOW', to_char(now(),'YYYY-MM-DD HH24:MI');
SELECT 'ERR', to_char(date_trunc('minute',occurred_at),'MM-DD HH24:MI'), name, route, params->>'path', params->>'message', app_version, count(*), count(DISTINCT install_id), min(to_char(occurred_at,'SS.MS')), max(to_char(occurred_at,'SS.MS')), max(to_char(created_at,'HH24:MI:SS')) FROM app_events WHERE event_type='error' AND occurred_at >= now() - interval '10 days' GROUP BY 2,3,4,5,6,7 ORDER BY 2;
SELECT 'ADDSCREEN', occurred_at::date, app_version, count(*), count(DISTINCT install_id) FROM app_events WHERE event_type='screen' AND route='addAttendance' GROUP BY 2,3 ORDER BY 2;
SELECT 'SRVERR', to_char(occurred_at,'MM-DD HH24:MI:SS'), method, route, status_code, left(message,150), via FROM server_error_logs WHERE occurred_at >= now() - interval '10 days' ORDER BY occurred_at DESC LIMIT 40;
WITH t AS (SELECT DISTINCT date_trunc('hour',occurred_at) h FROM app_events WHERE event_type='error' AND route='addAttendance' AND occurred_at >= now() - interval '10 days')
SELECT 'REQ', to_char(m.bucket_start,'MM-DD HH24:MI'), m.bucket_minutes, m.method, m.route, m.status_code, m.via, sum(m.request_count), round(sum(m.total_duration_ms)::numeric/sum(m.request_count)), max(m.max_duration_ms) FROM request_metrics m JOIN t ON m.bucket_start >= t.h AND m.bucket_start < t.h + interval '1 hour' GROUP BY 2,3,4,5,6,7 ORDER BY 2,5;
SELECT 'GAMESREQ', bucket_start::date, status_code, via, sum(request_count), round(sum(total_duration_ms)::numeric/sum(request_count)), max(max_duration_ms) FROM request_metrics WHERE route='/games' AND bucket_start >= now() - interval '10 days' GROUP BY 2,3,4 ORDER BY 2;
SQL
  docker compose -f docker-compose.prod.yml ps --format '{{.Name}} {{.Status}}'
  uptime; free -m
}
main </dev/null
