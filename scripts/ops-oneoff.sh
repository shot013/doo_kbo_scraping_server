#!/usr/bin/env bash
# One-off read-only (오늘 유저 액션 로그 분석 2, 2026-12-21 KST): 이벤트 이력, 오늘 설치별 흐름(id 없이), 서버 앱 API 호출과 교차 확인. 질문 글·설치 id는 출력하지 않음. 쓰기 없음, 외부 요청 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  cat > /tmp/useraction2.sql <<'SQL'
\pset pager off
-- 1. app_events 전체 이력: 날짜별 (KST)
SELECT (occurred_at AT TIME ZONE 'Asia/Seoul')::date d, COUNT(*) ev, COUNT(DISTINCT install_id) inst, COUNT(*) FILTER (WHERE event_type='action') act, COUNT(*) FILTER (WHERE event_type='error') err, string_agg(DISTINCT app_version, ',') vers
FROM app_events WHERE occurred_at >= now() - interval '60 day' GROUP BY 1 ORDER BY 1;
-- 2. app_daily_installs 전체: 날짜별 설치·신규
SELECT d.day, COUNT(*) inst, COUNT(*) FILTER (WHERE f.first_day=d.day) new_inst FROM app_daily_installs d
JOIN (SELECT install_id, MIN(day) first_day FROM app_daily_installs GROUP BY 1) f USING (install_id) GROUP BY 1 ORDER BY 1;
SELECT COUNT(DISTINCT install_id) all_installs_ever FROM app_daily_installs;
-- 3. 오늘 같은 시각까지 비교 (오늘 / 어제 / 지난주 월요일)
SELECT win, COUNT(a.*) ev, COUNT(DISTINCT a.install_id) inst, COUNT(DISTINCT a.session_id) sess, COUNT(*) FILTER (WHERE a.event_type='action') act, COUNT(*) FILTER (WHERE a.event_type='error') err FROM (VALUES
  ('1_today', timestamptz '2026-12-21 00:00+09', now()),
  ('2_yday_same', timestamptz '2026-12-20 00:00+09', now() - interval '1 day'),
  ('3_mon14_same', timestamptz '2026-12-14 00:00+09', now() - interval '7 day')) v(win, s, e)
LEFT JOIN app_events a ON a.occurred_at >= v.s AND a.occurred_at < v.e GROUP BY 1 ORDER BY 1;
-- 4. 오늘 설치별 흐름 (설치는 첫 이벤트 순 번호로만 표시)
WITH t AS (SELECT a.*, DENSE_RANK() OVER (ORDER BY f.first_at) u FROM app_events a JOIN (SELECT install_id, MIN(occurred_at) first_at FROM app_events WHERE occurred_at >= '2026-12-21 00:00+09' GROUP BY 1) f USING (install_id) WHERE a.occurred_at >= '2026-12-21 00:00+09')
SELECT u, (occurred_at AT TIME ZONE 'Asia/Seoul')::time(0) kst, event_type, name, route, previous_route, left(coalesce(params::text,''),70) p, app_version v, os_version os FROM t ORDER BY u, occurred_at;
-- 5. 어제 설치별 흐름
WITH t AS (SELECT a.*, DENSE_RANK() OVER (ORDER BY f.first_at) u FROM app_events a JOIN (SELECT install_id, MIN(occurred_at) first_at FROM app_events WHERE occurred_at >= '2026-12-20 00:00+09' AND occurred_at < '2026-12-21 00:00+09' GROUP BY 1) f USING (install_id) WHERE a.occurred_at >= '2026-12-20 00:00+09' AND a.occurred_at < '2026-12-21 00:00+09')
SELECT u, (occurred_at AT TIME ZONE 'Asia/Seoul')::time(0) kst, event_type, name, route, left(coalesce(params::text,''),70) p, app_version v, os_version os FROM t ORDER BY u, occurred_at;
-- 6. 서버 앱 API 호출(1시간 집계) 오늘 vs 어제 vs 지난주 월요일, via별 (앱 아닌 라우트 제외)
SELECT CASE WHEN bucket_start >= '2026-12-21 00:00+09' THEN '1_today' WHEN bucket_start >= '2026-12-20 00:00+09' THEN '2_yday' ELSE '3_mon14' END win, via,
  SUM(request_count) req, SUM(request_count) FILTER (WHERE status_code >= 500) r5xx, SUM(request_count) FILTER (WHERE status_code BETWEEN 400 AND 499) r4xx
FROM request_metrics WHERE bucket_minutes=60 AND route <> '(unmatched)' AND route <> '/app-events' AND route NOT LIKE '/admin%' AND route NOT LIKE '/scrape%'
 AND ((bucket_start >= '2026-12-20 00:00+09') OR (bucket_start >= '2026-12-14 00:00+09' AND bucket_start < '2026-12-15 00:00+09')) GROUP BY 1,2 ORDER BY 1,2;
-- 7. 오늘 시간대별 앱 API 호출 (via별)
SELECT EXTRACT(hour FROM bucket_start AT TIME ZONE 'Asia/Seoul')::int h, via, SUM(request_count) req FROM request_metrics
WHERE bucket_minutes=60 AND bucket_start >= '2026-12-21 00:00+09' AND route <> '(unmatched)' AND route <> '/app-events' AND route NOT LIKE '/admin%' AND route NOT LIKE '/scrape%' GROUP BY 1,2 ORDER BY 1,2;
-- 8. 오늘 앱 API 라우트 상위
SELECT method, route, via, SUM(request_count) req, SUM(request_count) FILTER (WHERE status_code>=400) err FROM request_metrics
WHERE bucket_minutes=60 AND bucket_start >= '2026-12-21 00:00+09' AND route <> '(unmatched)' AND route NOT LIKE '/admin%' AND route NOT LIKE '/scrape%' GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 25;
-- 9. 지난 14일 하루 집계(1440) 앱 API 호출과 via (있으면)
SELECT (bucket_start AT TIME ZONE 'Asia/Seoul')::date d, via, SUM(request_count) req FROM request_metrics
WHERE bucket_minutes=60 AND bucket_start >= '2026-12-07 00:00+09' AND route <> '(unmatched)' AND route <> '/app-events' AND route NOT LIKE '/admin%' AND route NOT LIKE '/scrape%' GROUP BY 1,2 ORDER BY 1,2;
-- 10. 오늘 기록 질문 시각과 그 설치가 이벤트를 보냈는지
SELECT (q.created_at AT TIME ZONE 'Asia/Seoul')::time(0) kst, q.status, q.cached, q.latency_ms, q.row_count, EXISTS (SELECT 1 FROM app_events a WHERE a.install_id=q.install_id) sends_events,
  (SELECT MIN(day) FROM app_daily_installs d WHERE d.install_id=q.install_id) first_day
FROM ask_record_questions q WHERE q.created_at >= '2026-12-21 00:00+09' ORDER BY 1;
-- 11. 기록 질문을 한 설치 수 (전체 기간), 그중 이벤트를 보낸 설치
SELECT COUNT(DISTINCT install_id) askers, COUNT(DISTINCT install_id) FILTER (WHERE EXISTS (SELECT 1 FROM app_daily_installs d WHERE d.install_id=q.install_id)) known FROM ask_record_questions q;
SQL
  docker compose -f docker-compose.prod.yml cp /tmp/useraction2.sql postgres:/tmp/useraction2.sql
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/useraction2.sql'
  docker compose -f docker-compose.prod.yml exec -T postgres rm -f /tmp/useraction2.sql
  rm -f /tmp/useraction2.sql
}
main </dev/null
