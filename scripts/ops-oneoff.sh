#!/usr/bin/env bash
# One-off read-only (2026-12-04~ 앱 사용자 수 합계): app_daily_installs·app_events를 날짜·버전별로 센 숫자만. 설치 id·사용자별 기록·질문 글은 출력하지 않음. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"' <<'SQL'
SELECT 'NOW', to_char(now(),'YYYY-MM-DD HH24:MI');
SELECT 'RANGE', min(day), max(day), count(DISTINCT install_id), count(*) FROM app_daily_installs;
SELECT 'TOTAL', count(DISTINCT install_id), count(DISTINCT install_id) FILTER (WHERE string_to_array(app_version,'.')::int[] >= '{2,3,2}') FROM app_daily_installs WHERE day >= '2026-12-04';
SELECT 'BEFORE_1204', count(DISTINCT install_id) FROM app_daily_installs WHERE day < '2026-12-04';
WITH f AS (SELECT install_id, min(day) d FROM app_daily_installs GROUP BY 1), days AS (SELECT generate_series('2026-12-04'::date, current_date, '1 day')::date d)
SELECT 'DAY', days.d, count(DISTINCT a.install_id), count(DISTINCT a.install_id) FILTER (WHERE string_to_array(a.app_version,'.')::int[] >= '{2,3,2}'), count(DISTINCT a.install_id) FILTER (WHERE f.d = days.d) FROM days LEFT JOIN app_daily_installs a ON a.day=days.d LEFT JOIN f USING (install_id) GROUP BY 2 ORDER BY 2;
SELECT 'VER', app_version, platform, count(DISTINCT install_id), min(day), max(day) FROM app_daily_installs WHERE day >= '2026-12-04' GROUP BY 2,3 ORDER BY 5,2;
SELECT 'ACTIVE_DAYS', n, count(*) FROM (SELECT count(DISTINCT day) n FROM app_daily_installs WHERE day >= '2026-12-04' AND string_to_array(app_version,'.')::int[] >= '{2,3,2}' GROUP BY install_id) t GROUP BY 2 ORDER BY 2;
SELECT 'EVENTS', count(*), count(DISTINCT install_id), count(DISTINCT session_id), count(*) FILTER (WHERE event_type='screen'), count(*) FILTER (WHERE event_type='error') FROM app_events WHERE occurred_at >= '2026-12-04' AND string_to_array(app_version,'.')::int[] >= '{2,3,2}';
SELECT 'EVENTS_DAY', occurred_at::date, count(DISTINCT install_id), count(DISTINCT session_id), count(*) FILTER (WHERE event_type='screen') FROM app_events WHERE occurred_at >= '2026-12-04' AND string_to_array(app_version,'.')::int[] >= '{2,3,2}' GROUP BY 2 ORDER BY 2;
SELECT 'EVENTS_OLDVER', app_version, count(DISTINCT install_id), count(*) FROM app_events WHERE occurred_at >= '2026-12-04' AND string_to_array(app_version,'.')::int[] < '{2,3,2}' GROUP BY 2 ORDER BY 2;
SELECT 'SCREEN', name, count(*), count(DISTINCT install_id) FROM app_events WHERE event_type='screen' AND occurred_at >= '2026-12-04' AND string_to_array(app_version,'.')::int[] >= '{2,3,2}' GROUP BY 2 ORDER BY 4 DESC,3 DESC LIMIT 12;
SQL
}
main </dev/null
