#!/usr/bin/env bash
# 읽기 전용: 구자욱 SSG 이동 확인 (SELECT, KBO 표 1회 조회만).
main() {
cd ~/doo_kbo_scraping_server || exit 1
q() {
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres \
    sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -P pager=off -X -q'
}
q <<'SQL'
SET TIME ZONE 'Asia/Seoul';
\echo === rows for 구자욱
SELECT id, announced_on, category_code, category_name, team_code, player_name, position, note, created_at, updated_at
FROM player_transactions WHERE player_name LIKE '%구자욱%' ORDER BY announced_on;
\echo === latest announced per category
SELECT category_code, category_name, max(announced_on), count(*) FROM player_transactions WHERE announced_on >= '2026-11-01' GROUP BY 1,2 ORDER BY 1;
\echo === FA contracts since 2026-11-01
SELECT announced_on, team_code, player_name, position, note, created_at FROM player_transactions WHERE category_code IN (13,17) AND announced_on >= '2026-11-01' ORDER BY announced_on;
\echo === recent scrape runs
SELECT scraped_at, status, items_scraped, error_message FROM scrape_source_health WHERE source_name='kbo-player-movements' ORDER BY scraped_at DESC LIMIT 6;
SQL
echo "=== KBO FA contract list now (bdSc=13, 2026)"
curl -s --max-time 20 -X POST 'https://www.koreabaseball.com/ws/Player.asmx/GetTradeList' \
  -H 'Content-Type: application/x-www-form-urlencoded; charset=UTF-8' -H 'X-Requested-With: XMLHttpRequest' \
  -H 'Referer: https://www.koreabaseball.com/Player/Trade.aspx' -H 'User-Agent: Mozilla/5.0' \
  --data 'seasonId=2026&monthId=0&bdSc=13&teamName=&searchIf=&pageNo=1&listCount=20' | head -c 4000; echo
}
main </dev/null
