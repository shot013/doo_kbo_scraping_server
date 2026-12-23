#!/usr/bin/env bash
# One-off read-only (3.0.0 출시 후 화면별·이동별 합계, 2026-12-20 12:00 KST~): app_events 합계 숫자만. 사용자별·세션별 행, 설치 id, 질문 글은 출력하지 않음. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"' <<'SQL'
SELECT 'NOW', to_char(now(),'YYYY-MM-DD HH24:MI');
SELECT 'SUM', count(*), count(DISTINCT install_id), count(DISTINCT session_id), count(*) FILTER (WHERE event_type='start'), count(*) FILTER (WHERE event_type='screen'), count(*) FILTER (WHERE event_type='action'), count(*) FILTER (WHERE event_type='error') FROM app_events WHERE occurred_at >= '2026-12-20 12:00+09';
SELECT 'DAY', occurred_at::date, count(DISTINCT install_id), count(DISTINCT session_id), count(*) FROM app_events WHERE occurred_at >= '2026-12-20 12:00+09' GROUP BY 2 ORDER BY 2;
SELECT 'NEW', count(*) FILTER (WHERE f >= '2026-12-20'), count(*) FROM (SELECT min(day) f FROM app_daily_installs WHERE install_id IN (SELECT install_id FROM app_events WHERE occurred_at >= '2026-12-20 12:00+09') GROUP BY install_id) t;
SELECT 'VER', app_version, platform, count(DISTINCT install_id), count(DISTINCT session_id) FROM app_events WHERE occurred_at >= '2026-12-20 12:00+09' GROUP BY 2,3 ORDER BY 4 DESC;
SELECT 'SCREEN', name, count(*), count(DISTINCT install_id), count(DISTINCT session_id) FROM app_events WHERE event_type='screen' AND occurred_at >= '2026-12-20 12:00+09' GROUP BY 2 ORDER BY 3 DESC;
SELECT 'MOVE', coalesce(previous_route,'(start)'), name, count(*), count(DISTINCT install_id) FROM app_events WHERE event_type='screen' AND occurred_at >= '2026-12-20 12:00+09' GROUP BY 2,3 ORDER BY 4 DESC;
SELECT 'LAST', name, count(*), count(DISTINCT install_id) FROM (SELECT DISTINCT ON (session_id) session_id, install_id, name FROM app_events WHERE event_type='screen' AND occurred_at >= '2026-12-20 12:00+09' ORDER BY session_id, occurred_at DESC, id DESC) t GROUP BY 2 ORDER BY 3 DESC;
SELECT 'DEPTH', n, count(*) FROM (SELECT count(*) FILTER (WHERE event_type='screen') n FROM app_events WHERE occurred_at >= '2026-12-20 12:00+09' GROUP BY session_id) t GROUP BY 2 ORDER BY 2;
SELECT 'ACTION', name, coalesce(params->>'card',''), count(*), count(DISTINCT install_id) FROM app_events WHERE event_type='action' AND occurred_at >= '2026-12-20 12:00+09' GROUP BY 2,3 ORDER BY 4 DESC;
SQL
}
main
