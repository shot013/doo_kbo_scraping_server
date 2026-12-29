#!/usr/bin/env bash
# One-off read-only (2026-12-21~ 주별 화면·이동·액션 합계): app_events 합계 숫자만. 사용자별·세션별 행, 설치 id, 질문 글, 오류 원문은 출력하지 않음. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"' <<'SQL'
\set w '(VALUES (\'ALL\',\'2026-12-21\'::timestamptz,\'2027-01-01\'::timestamptz),(\'W0\',\'2026-12-14\',\'2026-12-21\'),(\'W1\',\'2026-12-21\',\'2026-12-28\'),(\'W2\',\'2026-12-28\',\'2027-01-01\')) w(p,a,b) JOIN app_events e ON e.occurred_at >= w.a AND e.occurred_at < w.b'
SELECT 'NOW', to_char(now(),'YYYY-MM-DD HH24:MI');
SELECT 'SUM', p, count(*), count(DISTINCT install_id), count(DISTINCT session_id), count(*) FILTER (WHERE event_type='start'), count(*) FILTER (WHERE event_type='screen'), count(*) FILTER (WHERE event_type='action'), count(*) FILTER (WHERE event_type='error'), count(*) FILTER (WHERE install_id IS NULL), count(*) FILTER (WHERE session_id IS NULL) FROM :w GROUP BY 2 ORDER BY 2;
SELECT 'DAY', occurred_at::date, count(DISTINCT install_id), count(DISTINCT session_id), count(*) FILTER (WHERE event_type='screen') FROM app_events WHERE occurred_at >= '2026-12-21' GROUP BY 2 ORDER BY 2;
SELECT 'NEW', p, count(*) FILTER (WHERE f >= a::date), count(*) FROM (SELECT DISTINCT p, a, install_id FROM :w) x JOIN (SELECT install_id, min(day) f FROM app_daily_installs GROUP BY 1) t USING (install_id) GROUP BY 2 ORDER BY 2;
SELECT 'BOTHWEEKS', count(*) FROM (SELECT install_id FROM app_events WHERE occurred_at >= '2026-12-21' GROUP BY 1 HAVING min(occurred_at) < '2026-12-28' AND max(occurred_at) >= '2026-12-28') t;
SELECT 'MULTIDAY', count(*) FILTER (WHERE n >= 2), count(*) FROM (SELECT count(DISTINCT occurred_at::date) n FROM app_events WHERE occurred_at >= '2026-12-21' GROUP BY install_id) t;
SELECT 'VER', p, app_version, platform, count(DISTINCT install_id), count(DISTINCT session_id) FROM :w GROUP BY 2,3,4 ORDER BY 2,3;
SELECT 'SCREEN', p, name, count(*), count(DISTINCT install_id), count(DISTINCT session_id) FROM :w WHERE event_type='screen' GROUP BY 2,3 ORDER BY 2,4 DESC;
SELECT 'MOVE', p, coalesce(previous_route,'(start)'), name, count(*), count(DISTINCT install_id) FROM :w WHERE event_type='screen' GROUP BY 2,3,4 ORDER BY 2,5 DESC;
SELECT 'LAST', p, name, count(*), count(DISTINCT install_id) FROM (SELECT DISTINCT ON (p, session_id) p, session_id, install_id, name FROM :w WHERE event_type='screen' ORDER BY p, session_id, occurred_at DESC, e.id DESC) t GROUP BY 2,3 ORDER BY 2,4 DESC;
SELECT 'DEPTH', p, n, count(*) FROM (SELECT p, count(*) FILTER (WHERE event_type='screen') n FROM :w GROUP BY p, session_id) t GROUP BY 2,3 ORDER BY 2,3;
SELECT 'ACTION', p, name, coalesce(params->>'card',''), count(*), count(DISTINCT install_id) FROM :w WHERE event_type='action' GROUP BY 2,3,4 ORDER BY 2,5 DESC;
SELECT 'ERROR', p, name, route, count(*), count(DISTINCT install_id) FROM :w WHERE event_type='error' GROUP BY 2,3,4 ORDER BY 2,5 DESC;
SQL
}
main </dev/null
