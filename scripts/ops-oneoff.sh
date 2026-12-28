#!/usr/bin/env bash
# One-off read-only (2026-12-04~ 앱 사용자 수 합계): app_daily_installs·app_events를 날짜·버전별로 센 숫자만. 설치 id·사용자별 기록·질문 글은 출력하지 않음. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"' <<'SQL'
SELECT 'NOW', to_char(now(),'YYYY-MM-DD HH24:MI');
WITH u AS (SELECT install_id, day, CASE WHEN day < '2026-12-21' THEN '1204-1220' ELSE '1221-' END p FROM app_daily_installs WHERE day >= '2026-12-04' AND string_to_array(app_version,'.')::int[] >= '{2,3,2}'), f AS (SELECT install_id, min(day) d FROM app_daily_installs GROUP BY 1)
SELECT 'PERIOD', coalesce(p,'ALL'), count(DISTINCT install_id), count(DISTINCT install_id) FILTER (WHERE f.d = u.day), count(DISTINCT install_id) FILTER (WHERE f.d < '2026-12-04') FROM u JOIN f USING (install_id) GROUP BY ROLLUP(p) ORDER BY 2;
SELECT 'MULTIDAY', count(*) FILTER (WHERE n >= 2), count(*) FROM (SELECT count(DISTINCT day) n FROM app_daily_installs WHERE day >= '2026-12-04' AND string_to_array(app_version,'.')::int[] >= '{2,3,2}' GROUP BY install_id) t;
SELECT 'SESSIONS', CASE WHEN t < '2026-12-21' THEN '1204-1220' ELSE '1221-' END, count(*) FROM (SELECT session_id, min(occurred_at) t FROM app_events WHERE occurred_at >= '2026-12-04' AND session_id IS NOT NULL AND string_to_array(app_version,'.')::int[] >= '{2,3,2}' GROUP BY 1) s GROUP BY 2 ORDER BY 2;
SQL
}
main </dev/null
