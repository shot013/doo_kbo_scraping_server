#!/usr/bin/env bash
# One-off read-only (2026-12-14~ 기록 질문 사용량 주별 합계): 합계 숫자만. 질문 글·답변·sql·오류 원문·설치 id는 출력하지 않음. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"' <<'SQL'
\set w '(VALUES (\'ALL\',\'2026-12-21\'::timestamptz,\'2027-01-01\'::timestamptz),(\'W0\',\'2026-12-14\',\'2026-12-21\'),(\'W1\',\'2026-12-21\',\'2026-12-28\'),(\'W2\',\'2026-12-28\',\'2027-01-01\')) w(p,a,b)'
\set q '(SELECT *, CASE WHEN install_id IN (SELECT install_id FROM app_daily_installs UNION SELECT install_id FROM app_events) THEN \'APP\' ELSE \'UNTRACKED\' END t FROM ask_record_questions) q'
SELECT 'NOW', to_char(now(),'YYYY-MM-DD HH24:MI');
SELECT 'Q', p, t, count(*), count(DISTINCT install_id), count(*) FILTER (WHERE cached), round(avg(latency_ms) FILTER (WHERE NOT cached)), round(percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE NOT cached)), max(latency_ms) FROM :w JOIN :q ON created_at >= a AND created_at < b GROUP BY 2,3 ORDER BY 2,3;
SELECT 'STATUS', p, t, status, count(*), count(DISTINCT install_id) FROM :w JOIN :q ON created_at >= a AND created_at < b GROUP BY 2,3,4 ORDER BY 2,3,5 DESC;
SELECT 'RATING', p, t, status, coalesce(rating,'NONE'), count(*) FROM :w JOIN :q ON created_at >= a AND created_at < b GROUP BY 2,3,4,5 ORDER BY 2,3;
SELECT 'DAY', created_at::date, t, count(*), count(DISTINCT install_id) FROM :q WHERE created_at >= '2026-12-14' GROUP BY 2,3 ORDER BY 2,3;
SELECT 'FUNNEL', p, count(DISTINCT install_id), count(DISTINCT session_id), count(*) FILTER (WHERE event_type='screen' AND name='askRecord'), count(DISTINCT install_id) FILTER (WHERE event_type='screen' AND name='askRecord'), count(DISTINCT session_id) FILTER (WHERE event_type='screen' AND name='askRecord'), count(*) FILTER (WHERE name='ask_submit'), count(DISTINCT install_id) FILTER (WHERE name='ask_submit'), count(DISTINCT session_id) FILTER (WHERE name='ask_submit') FROM :w JOIN app_events e ON occurred_at >= a AND occurred_at < b GROUP BY 2 ORDER BY 2;
SELECT 'EVENT', p, name, coalesce(params->>'result',params->>'reason',params->>'rating',''), count(*), count(DISTINCT install_id) FROM :w JOIN app_events e ON occurred_at >= a AND occurred_at < b WHERE name IN ('ask_answered','ask_failed','ask_feedback','ask_submit') GROUP BY 2,3,4 ORDER BY 2,3;
SQL
}
main </dev/null
