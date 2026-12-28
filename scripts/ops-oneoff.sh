#!/usr/bin/env bash
# One-off read-only (앱 오류 flutter_error · players 원인): 오류 합계와 오류 직전·직후 이벤트 종류별 합계. 설치 id·실행별 시간순 기록은 출력하지 않는다. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"' <<'SQL'
SELECT 'NOW', to_char(now(),'YYYY-MM-DD HH24:MI');
SELECT 'ALLERR', to_char(occurred_at,'MM-DD HH24:MI:SS'), name, route, params::text, app_version, os_version, count(*) FROM app_events WHERE event_type='error' AND name <> 'api_error' GROUP BY 2,3,4,5,6,7 ORDER BY 2;
WITH e AS (SELECT session_id s, min(occurred_at) t FROM app_events WHERE event_type='error' AND name='flutter_error' AND route='players' GROUP BY 1)
SELECT 'AROUND', CASE WHEN a.occurred_at < e.t THEN 'before' ELSE 'after' END, a.event_type, a.name, a.route, count(*), round(extract(epoch FROM min(a.occurred_at-e.t))::numeric,1), round(extract(epoch FROM max(a.occurred_at-e.t))::numeric,1) FROM app_events a JOIN e ON a.session_id=e.s WHERE a.event_type<>'error' AND a.occurred_at BETWEEN e.t - interval '60 seconds' AND e.t + interval '10 minutes' GROUP BY 2,3,4,5 ORDER BY 2 DESC,7;
SELECT 'PLAYERS_VISITS', app_version, count(*), count(DISTINCT session_id) FROM app_events WHERE event_type='screen' AND name='players' AND occurred_at >= now() - interval '30 days' GROUP BY 2;
SQL
}
main </dev/null
