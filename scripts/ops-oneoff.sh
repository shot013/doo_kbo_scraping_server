#!/usr/bin/env bash
# One-off read-only (오늘 유저 액션 로그 분석, 2026-12-21 KST): app_events·app_daily_installs·ask_record_questions 집계만. 질문 글·설치 id는 출력하지 않음. 쓰기 없음, 외부 요청 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  cat > /tmp/useraction.sql <<'SQL'
\pset pager off
CREATE TEMP VIEW w AS SELECT * FROM (VALUES
  ('1_today', timestamptz '2026-12-21 00:00+09', now()),
  ('2_yday_same', timestamptz '2026-12-20 00:00+09', now() - interval '1 day'),
  ('3_lastweek_same', timestamptz '2026-12-14 00:00+09', now() - interval '7 day')) v(win, s, e);
-- 1. 창별 요약 (같은 시각까지)
SELECT w.win, COUNT(*) ev, COUNT(DISTINCT install_id) installs, COUNT(DISTINCT session_id) sessions,
  COUNT(*) FILTER (WHERE event_type='start') starts, COUNT(*) FILTER (WHERE event_type='screen') screens,
  COUNT(*) FILTER (WHERE event_type='action') actions, COUNT(*) FILTER (WHERE event_type='error') errors
FROM w JOIN app_events a ON a.occurred_at >= w.s AND a.occurred_at < w.e GROUP BY 1 ORDER BY 1;
-- 2. 최근 9일 하루 전체 요약 (KST)
SELECT (occurred_at AT TIME ZONE 'Asia/Seoul')::date d, COUNT(*) ev, COUNT(DISTINCT install_id) installs, COUNT(DISTINCT session_id) sessions,
  COUNT(*) FILTER (WHERE event_type='action') actions, COUNT(*) FILTER (WHERE event_type='error') errors
FROM app_events WHERE occurred_at >= '2026-12-13 00:00+09' GROUP BY 1 ORDER BY 1;
-- 3. app_daily_installs 날짜별 설치 수와 신규(그 날이 첫 날인 설치)
SELECT d.day, COUNT(*) installs, COUNT(*) FILTER (WHERE f.first_day = d.day) new_installs
FROM app_daily_installs d JOIN (SELECT install_id, MIN(day) first_day FROM app_daily_installs GROUP BY 1) f USING (install_id)
WHERE d.day >= '2026-12-13' GROUP BY 1 ORDER BY 1;
-- 4. 오늘 설치별: 첫 등장일 묶음(오늘/1~7일 전/8일 이상)
SELECT CASE WHEN f.first_day='2026-12-21' THEN 'new_today' WHEN f.first_day >= '2026-12-14' THEN 'first_1to7d' ELSE 'first_8d_plus' END grp, COUNT(*) installs
FROM app_daily_installs d JOIN (SELECT install_id, MIN(day) first_day FROM app_daily_installs GROUP BY 1) f USING (install_id)
WHERE d.day='2026-12-21' GROUP BY 1 ORDER BY 1;
-- 5. 오늘 앱 버전·플랫폼 (설치 수, 이벤트 수) vs 어제 전체
SELECT (occurred_at AT TIME ZONE 'Asia/Seoul')::date d, app_version, platform, COUNT(DISTINCT install_id) installs, COUNT(*) ev
FROM app_events WHERE occurred_at >= '2026-12-19 00:00+09' GROUP BY 1,2,3 ORDER BY 1,4 DESC;
-- 6. 오늘 OS 버전 (설치 수)
SELECT platform, os_version, COUNT(DISTINCT install_id) installs FROM app_events WHERE occurred_at >= '2026-12-21 00:00+09' GROUP BY 1,2 ORDER BY 3 DESC LIMIT 15;
-- 7. 오늘 액션 이름 상위 (건수, 설치 수) + 어제 같은 시각까지
SELECT a.name, COUNT(*) FILTER (WHERE occurred_at >= '2026-12-21 00:00+09') today, COUNT(DISTINCT install_id) FILTER (WHERE occurred_at >= '2026-12-21 00:00+09') today_inst,
  COUNT(*) FILTER (WHERE occurred_at < now() - interval '1 day') yday_same, COUNT(*) FILTER (WHERE occurred_at < '2026-12-21 00:00+09') yday_full
FROM app_events a WHERE event_type='action' AND occurred_at >= '2026-12-20 00:00+09' GROUP BY 1 ORDER BY 2 DESC LIMIT 40;
-- 8. 오늘 액션의 params 키 (이름별)
SELECT name, k, COUNT(*) FROM app_events, jsonb_object_keys(coalesce(params,'{}'::jsonb)) k WHERE event_type='action' AND occurred_at >= '2026-12-21 00:00+09' GROUP BY 1,2 ORDER BY 1,3 DESC LIMIT 60;
-- 9. 오늘 화면 진입 상위 (route)
SELECT coalesce(route, name) scr, COUNT(*) FILTER (WHERE occurred_at >= '2026-12-21 00:00+09') today, COUNT(DISTINCT install_id) FILTER (WHERE occurred_at >= '2026-12-21 00:00+09') today_inst,
  COUNT(*) FILTER (WHERE occurred_at < now() - interval '1 day') yday_same
FROM app_events WHERE event_type='screen' AND occurred_at >= '2026-12-20 00:00+09' GROUP BY 1 ORDER BY 2 DESC LIMIT 30;
-- 10. 시간대 분포(KST): 오늘 / 어제 / 지난주 월요일
SELECT EXTRACT(hour FROM occurred_at AT TIME ZONE 'Asia/Seoul')::int h,
  COUNT(*) FILTER (WHERE occurred_at >= '2026-12-21 00:00+09') ev_today,
  COUNT(DISTINCT install_id) FILTER (WHERE occurred_at >= '2026-12-21 00:00+09') inst_today,
  COUNT(*) FILTER (WHERE occurred_at >= '2026-12-20 00:00+09' AND occurred_at < '2026-12-21 00:00+09') ev_yday,
  COUNT(*) FILTER (WHERE occurred_at >= '2026-12-14 00:00+09' AND occurred_at < '2026-12-15 00:00+09') ev_mon14
FROM app_events WHERE occurred_at >= '2026-12-14 00:00+09' AND (occurred_at >= '2026-12-20 00:00+09' OR occurred_at < '2026-12-15 00:00+09') GROUP BY 1 ORDER BY 1;
-- 11. 오늘 설치별 이벤트 수·세션 수 분포
SELECT width_bucket(n, ARRAY[1,5,20,50,100,200,500]) b, MIN(n), MAX(n), COUNT(*) installs, SUM(n) ev, ROUND(AVG(s),1) avg_sessions FROM (
 SELECT install_id, COUNT(*) n, COUNT(DISTINCT session_id) s FROM app_events WHERE occurred_at >= '2026-12-21 00:00+09' GROUP BY 1) t GROUP BY 1 ORDER BY 1;
-- 12. 오늘 상위 5개 설치가 차지하는 비중 (id 없이)
SELECT rank, n, version, sessions, first_kst, last_kst FROM (
 SELECT ROW_NUMBER() OVER (ORDER BY COUNT(*) DESC) rank, COUNT(*) n, MAX(app_version) version, COUNT(DISTINCT session_id) sessions,
  (MIN(occurred_at) AT TIME ZONE 'Asia/Seoul')::time(0) first_kst, (MAX(occurred_at) AT TIME ZONE 'Asia/Seoul')::time(0) last_kst
 FROM app_events WHERE occurred_at >= '2026-12-21 00:00+09' GROUP BY install_id) t WHERE rank <= 8;
-- 13. 오늘 오류 (이름·버전·OS·설치 수)
SELECT name, app_version, platform, os_version, COUNT(*) n, COUNT(DISTINCT install_id) inst, (MIN(occurred_at) AT TIME ZONE 'Asia/Seoul')::time(0) first_kst, (MAX(occurred_at) AT TIME ZONE 'Asia/Seoul')::time(0) last_kst
FROM app_events WHERE event_type='error' AND occurred_at >= '2026-12-21 00:00+09' GROUP BY 1,2,3,4 ORDER BY 5 DESC LIMIT 25;
-- 14. 오늘 오류 params 요약 (route, 상태 코드 등 앞 120자)
SELECT name, route, left(params::text,120) p, COUNT(*) FROM app_events WHERE event_type='error' AND occurred_at >= '2026-12-21 00:00+09' GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 20;
-- 15. 기록 질문(AI): 창별 건수·상태·평가·캐시·지연·비용
SELECT w.win, COUNT(q.*) q, COUNT(DISTINCT q.install_id) inst,
  COUNT(*) FILTER (WHERE q.status IS NOT NULL) _, string_agg(DISTINCT q.status, ',') statuses,
  COUNT(*) FILTER (WHERE q.cached) cached, COUNT(*) FILTER (WHERE q.rating IS NOT NULL) rated,
  ROUND(AVG(q.latency_ms)) avg_ms, MAX(q.latency_ms) max_ms, ROUND(SUM(q.cost_usd)::numeric,4) cost
FROM w LEFT JOIN ask_record_questions q ON q.created_at >= w.s AND q.created_at < w.e GROUP BY 1 ORDER BY 1;
SELECT (created_at AT TIME ZONE 'Asia/Seoul')::date d, status, rating, COUNT(*) n, COUNT(DISTINCT install_id) inst, ROUND(AVG(latency_ms)) avg_ms, string_agg(DISTINCT left(coalesce(error,''),40), ' | ') errs
FROM ask_record_questions WHERE created_at >= '2026-12-14 00:00+09' GROUP BY 1,2,3 ORDER BY 1,2,3;
-- 16. 오늘 기록 질문 모델과 행 수
SELECT model, COUNT(*), ROUND(AVG(row_count),1) avg_rows, COUNT(*) FILTER (WHERE row_count=0) zero_rows FROM ask_record_questions WHERE created_at >= '2026-12-21 00:00+09' GROUP BY 1;
-- 17. 3.0.0 전환: 날짜별 버전별 설치 수 (app_daily_installs)
SELECT day, app_version, COUNT(*) FROM app_daily_installs WHERE day >= '2026-12-18' GROUP BY 1,2 ORDER BY 1,3 DESC;
-- 18. 오늘 쓰지 않은 기존 사용자 vs 어제 사용자 중 오늘 돌아온 비율
SELECT COUNT(*) yday_installs, COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM app_daily_installs t WHERE t.day='2026-12-21' AND t.install_id=y.install_id)) back_today
FROM app_daily_installs y WHERE y.day='2026-12-20';
-- 19. 오늘 이벤트 수신 지연(occurred vs created) 확인
SELECT COUNT(*) FILTER (WHERE created_at - occurred_at > interval '1 hour') late_1h, MAX(created_at - occurred_at) max_lag, MAX(occurred_at) AT TIME ZONE 'Asia/Seoul' last_event_kst FROM app_events WHERE occurred_at >= '2026-12-21 00:00+09';
SQL
  docker compose -f docker-compose.prod.yml cp /tmp/useraction.sql postgres:/tmp/useraction.sql
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/useraction.sql'
  docker compose -f docker-compose.prod.yml exec -T postgres rm -f /tmp/useraction.sql
  rm -f /tmp/useraction.sql
}
main </dev/null
