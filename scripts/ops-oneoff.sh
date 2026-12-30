#!/usr/bin/env bash
# One-off read-only (2026-12-21~ 신규·기존 유저별 마지막 화면 합계): app_events 합계 숫자만. 사용자별·세션별 행, 설치 id는 출력하지 않음. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"' <<'SQL'
\set s '(SELECT x.*, CASE WHEN x.d <= f.d THEN \'NEW\' ELSE \'OLD\' END g, x.d < f.d bad, f.d < \'2026-12-21\' pre FROM (SELECT session_id, install_id, min(occurred_at)::date d, count(*) FILTER (WHERE event_type=\'screen\') n, (array_agg(name ORDER BY occurred_at DESC, id DESC) FILTER (WHERE event_type=\'screen\'))[1] l FROM app_events WHERE occurred_at >= \'2026-12-21\' GROUP BY 1,2) x JOIN (SELECT install_id, min(d) d FROM (SELECT install_id, min(day) d FROM app_daily_installs GROUP BY 1 UNION ALL SELECT install_id, min(occurred_at)::date FROM app_events GROUP BY 1) q GROUP BY 1) f USING (install_id)) s'
SELECT 'NOW', to_char(now(),'YYYY-MM-DD HH24:MI');
SELECT 'SUM', count(*), count(DISTINCT install_id), count(DISTINCT session_id), count(*) FILTER (WHERE bad), count(DISTINCT install_id) FILTER (WHERE pre), count(*) FILTER (WHERE pre), count(*) FILTER (WHERE n = 0) FROM :s;
SELECT 'GROUP', g, count(DISTINCT install_id), count(*), sum(n), count(*) FILTER (WHERE n = 1 AND l = 'home'), count(DISTINCT install_id) FILTER (WHERE n = 1 AND l = 'home') FROM :s GROUP BY 2 ORDER BY 2;
SELECT 'LAST', g, l, count(*), count(DISTINCT install_id) FROM :s GROUP BY 2,3 ORDER BY 2,4 DESC;
SELECT 'DAY', d, g, count(DISTINCT install_id), count(*) FROM :s GROUP BY 2,3 ORDER BY 2,3;
SQL
}
main </dev/null
