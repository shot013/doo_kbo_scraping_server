#!/usr/bin/env bash
# One-off read-only (시즌 스크래핑 서버 부담 점검): 수집 회차·소요 시간·중복 수집과 메모리 상태를 본다. 쓰기 없음, 외부 요청 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  echo '== memory =='
  free -m; swapon --show; uptime
  ps -C dockerd -o pid,rss,vsz,etime,cmd --no-headers
  docker stats --no-stream --format '{{.Name}} {{.MemUsage}} {{.CPUPerc}}'
  docker system df
  echo '== kernel oom (since boot) =='
  sudo dmesg -T 2>/dev/null | grep -iE 'out of memory|oom-kill|killed process' | tail -20
  echo '== journal oom (2026-03..) =='
  sudo journalctl -k --since 2026-03-01 --no-pager 2>/dev/null | grep -iE 'out of memory|oom-kill|killed process' | tail -20
  echo '== app chromium/naver log lines 3h =='
  docker compose -f docker-compose.prod.yml logs --since 24h --no-color app | grep -ciE 'chromium|naver'
  cat > /tmp/seasonload.sql <<'SQL'
\pset pager off
-- 1. 월별 소스별 회차·성공·소요(ms)·건수
SELECT to_char(scraped_at AT TIME ZONE 'Asia/Seoul','YYYY-MM') AS m, source_name, COUNT(*) AS runs,
  SUM((status::text='SUCCESS')::int) AS ok, ROUND(AVG(duration_ms)) AS avg_ms,
  ROUND(percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms)) AS p95_ms, MAX(duration_ms) AS max_ms,
  ROUND(SUM(duration_ms)/1000.0/60) AS total_min, SUM(items_scraped) AS items
FROM scrape_source_health GROUP BY 1,2 ORDER BY 1,2;
-- 2. 2026-09 정규시즌: KST 시각별 소스별 회차와 합계 소요(초)
SELECT EXTRACT(hour FROM scraped_at AT TIME ZONE 'Asia/Seoul')::int AS h, source_name, COUNT(*) AS runs,
  ROUND(SUM(duration_ms)/1000.0) AS total_s, ROUND(AVG(duration_ms)) AS avg_ms
FROM scrape_source_health WHERE scraped_at >= '2026-09-01 00:00+09' AND scraped_at < '2026-10-01 00:00+09'
GROUP BY 1,2 ORDER BY 1,2;
-- 3. 2026-09 문자중계: 한 경기를 몇 번 받았나
SELECT runs AS times_scraped, COUNT(*) AS games FROM (
  SELECT target_url, COUNT(*) AS runs FROM scrape_source_health
  WHERE source_name='naver-play-by-play' AND scraped_at >= '2026-09-01 00:00+09' AND scraped_at < '2026-10-01 00:00+09'
  GROUP BY 1) t GROUP BY 1 ORDER BY 1;
SELECT COUNT(DISTINCT target_url) AS games, COUNT(*) AS runs, ROUND(SUM(duration_ms)/1000.0/60) AS total_min, ROUND(AVG(duration_ms)) AS avg_ms
FROM scrape_source_health WHERE source_name='naver-play-by-play' AND scraped_at >= '2026-09-01 00:00+09' AND scraped_at < '2026-10-01 00:00+09';
-- 4. 2026-09 진행 중 박스스코어: 한 경기를 몇 번 받았나
SELECT runs AS times_scraped, COUNT(*) AS games FROM (
  SELECT target_url, COUNT(*) AS runs FROM scrape_source_health
  WHERE source_name='naver-box-score' AND scraped_at >= '2026-09-01 00:00+09' AND scraped_at < '2026-10-01 00:00+09'
  GROUP BY 1) t GROUP BY 1 ORDER BY 1;
-- 5. 2026-09 경기 시작 시각 분포와 점수표 첫 저장까지 걸린 시간
SELECT EXTRACT(hour FROM g.scheduled_at AT TIME ZONE 'Asia/Seoul')::int AS start_h, EXTRACT(isodow FROM g.game_date)::int AS dow, COUNT(*) AS games,
  ROUND(AVG(EXTRACT(epoch FROM (l.first_saved - g.scheduled_at))/3600)::numeric, 2) AS avg_h_to_linescore,
  ROUND(MIN(EXTRACT(epoch FROM (l.first_saved - g.scheduled_at))/3600)::numeric, 2) AS min_h,
  ROUND(MAX(EXTRACT(epoch FROM (l.first_saved - g.scheduled_at))/3600)::numeric, 2) AS max_h
FROM games g LEFT JOIN (SELECT game_id, MIN(created_at) AS first_saved FROM game_line_scores GROUP BY 1) l ON l.game_id = g.id
WHERE g.game_date >= '2026-09-01' AND g.game_date < '2026-10-01' AND g.status::text = 'FINISHED'
GROUP BY 1,2 ORDER BY 2,1;
-- 6. 경기 있는 날 수와 하루 경기 수 (2026-09)
SELECT COUNT(DISTINCT game_date) AS game_days, COUNT(*) AS games FROM games WHERE game_date >= '2026-09-01' AND game_date < '2026-10-01' AND status::text='FINISHED';
-- 7. 앱 요청이 몰리는 시각 (남아 있는 기간)
SELECT MIN(bucket_start), MAX(bucket_start) FROM request_metrics;
SELECT EXTRACT(hour FROM bucket_start AT TIME ZONE 'Asia/Seoul')::int AS h, SUM(request_count) AS reqs
FROM request_metrics GROUP BY 1 ORDER BY 1;
SQL
  docker compose -f docker-compose.prod.yml cp /tmp/seasonload.sql postgres:/tmp/seasonload.sql
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/seasonload.sql'
  docker compose -f docker-compose.prod.yml exec -T postgres rm -f /tmp/seasonload.sql
  rm -f /tmp/seasonload.sql
}
main </dev/null
