#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge). naver-box-score failure investigation: no data is written.
main() {
cd ~/doo_kbo_scraping_server || exit 1
C=(docker compose -f docker-compose.prod.yml)
PSQL() { "${C[@]}" exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -P pager=off -c \"$1\""; }

echo '##### deployed commit'
git log --oneline -1
echo '##### per source: all time'
PSQL "SELECT source_name, count(*) total, count(*) FILTER (WHERE status='FAILURE') fail, round(100.0*count(*) FILTER (WHERE status='FAILURE')/count(*),1) fail_pct, min(scraped_at)::date first, max(scraped_at) last FROM scrape_source_health GROUP BY 1 ORDER BY 1;"
echo '##### per source: last 30 days'
PSQL "SELECT source_name, count(*) total, count(*) FILTER (WHERE status='FAILURE') fail, round(100.0*count(*) FILTER (WHERE status='FAILURE')/count(*),1) fail_pct FROM scrape_source_health WHERE scraped_at > now() - interval '30 days' GROUP BY 1 ORDER BY 1;"
echo '##### per source: last 7 days'
PSQL "SELECT source_name, count(*) total, count(*) FILTER (WHERE status='FAILURE') fail FROM scrape_source_health WHERE scraped_at > now() - interval '7 days' GROUP BY 1 ORDER BY 1;"
echo '##### box-score failures by message'
PSQL "SELECT left(error_message,140) msg, count(*), min(scraped_at) first, max(scraped_at) last FROM scrape_source_health WHERE source_name='naver-box-score' AND status='FAILURE' GROUP BY 1 ORDER BY 2 DESC LIMIT 20;"
echo '##### box-score success with partial-save message'
PSQL "SELECT left(error_message,100) msg, count(*) FROM scrape_source_health WHERE source_name='naver-box-score' AND status='SUCCESS' GROUP BY 1 ORDER BY 2 DESC LIMIT 10;"
echo '##### box-score by KST date'
PSQL "SELECT (scraped_at AT TIME ZONE 'Asia/Seoul')::date d, count(*) total, count(*) FILTER (WHERE status='FAILURE') fail FROM scrape_source_health WHERE source_name='naver-box-score' GROUP BY 1 ORDER BY 1 DESC LIMIT 60;"
echo '##### box-score by KST hour'
PSQL "SELECT extract(hour FROM scraped_at AT TIME ZONE 'Asia/Seoul')::int h, count(*) total, count(*) FILTER (WHERE status='FAILURE') fail FROM scrape_source_health WHERE source_name='naver-box-score' GROUP BY 1 ORDER BY 1;"
echo '##### box-score failures: game status now and gap between game start and scrape'
PSQL "SELECT g.status, count(*), round(avg(extract(epoch FROM (h.scraped_at - (g.game_date::timestamp + g.game_time::time) AT TIME ZONE 'Asia/Seoul'))/60)) avg_min_after_start FROM scrape_source_health h LEFT JOIN games g ON h.target_url LIKE '%' || g.id || '%' WHERE h.source_name='naver-box-score' AND h.status='FAILURE' GROUP BY 1;" || true
echo '##### games columns'
PSQL "SELECT column_name FROM information_schema.columns WHERE table_name='games' ORDER BY ordinal_position;"
echo '##### last 15 box-score rows'
PSQL "SELECT id, scraped_at AT TIME ZONE 'Asia/Seoul' kst, status, http_status_code, duration_ms, items_scraped, left(error_message,90) msg, right(target_url,40) url FROM scrape_source_health WHERE source_name='naver-box-score' ORDER BY id DESC LIMIT 15;"
echo '##### app logs (last 7d) box-score lines'
"${C[@]}" logs --since 168h --no-color app 2>&1 | grep -E 'naver-box-score|game-stats scrape failed' | tail -20
echo '##### done'
}
main </dev/null
