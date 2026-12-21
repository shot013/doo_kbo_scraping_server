#!/usr/bin/env bash
# One-off read-only (시즌 스크래핑 서버 부담 점검 2): 새 시즌 기록 수집의 소요와 선수 이동 새 줄이 들어오는 시각. 쓰기 없음, 외부 요청 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  cat > /tmp/seasonload2.sql <<'SQL'
\pset pager off
-- 1. 시즌 기록 수집(2026-12-14 이후): 회차별 소요와 줄 수
SELECT (scraped_at AT TIME ZONE 'Asia/Seoul')::timestamp(0) AS kst, status::text, duration_ms, items_scraped, left(coalesce(error_message,''),80) AS err
FROM scrape_source_health WHERE source_name IN ('kbo-season-stats','kbo-team-rank') AND scraped_at >= '2026-12-14 00:00+09' ORDER BY scraped_at;
-- 2. 선수 이동: 새 줄이 처음 들어온 KST 시각별 (첫 적재일 제외)
SELECT EXTRACT(hour FROM created_at AT TIME ZONE 'Asia/Seoul')::int AS h, COUNT(*) AS new_rows, COUNT(DISTINCT (created_at AT TIME ZONE 'Asia/Seoul')::date) AS days
FROM player_transactions WHERE created_at >= (SELECT MIN(created_at) + interval '1 day' FROM player_transactions) GROUP BY 1 ORDER BY 1;
-- 3. 선수 이동: 날짜별 새 줄 수와 공시일과의 차이
SELECT (created_at AT TIME ZONE 'Asia/Seoul')::date AS d, COUNT(*) AS new_rows, MIN(announced_on) AS min_ann, MAX(announced_on) AS max_ann
FROM player_transactions WHERE created_at >= (SELECT MIN(created_at) + interval '1 day' FROM player_transactions) GROUP BY 1 ORDER BY 1;
-- 4. 2026-09 경기 상태별 시각: 문자중계 회차가 처음 잡힌 시각(경기별 첫 회차) 분포
SELECT EXTRACT(hour FROM first_at AT TIME ZONE 'Asia/Seoul')::int AS first_h, COUNT(*) AS games FROM (
  SELECT target_url, MIN(scraped_at) AS first_at FROM scrape_source_health
  WHERE source_name='naver-play-by-play' AND scraped_at >= '2026-09-01 00:00+09' AND scraped_at < '2026-10-01 00:00+09' GROUP BY 1) t GROUP BY 1 ORDER BY 1;
SQL
  docker compose -f docker-compose.prod.yml cp /tmp/seasonload2.sql postgres:/tmp/seasonload2.sql
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/seasonload2.sql'
  docker compose -f docker-compose.prod.yml exec -T postgres rm -f /tmp/seasonload2.sql
  rm -f /tmp/seasonload2.sql
}
main </dev/null
