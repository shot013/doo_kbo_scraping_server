#!/usr/bin/env bash
# 읽기 전용: 16시 수집 뒤 구자욱 FA 계약 반영 확인 (SELECT, GET만).
main() {
cd ~/doo_kbo_scraping_server || exit 1
q() {
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres \
    sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -P pager=off -X -q'
}
q <<'SQL'
SET TIME ZONE 'Asia/Seoul';
\echo === rows for 구자욱
SELECT id, announced_on, category_code, category_name, team_code, player_name, position, note, created_at FROM player_transactions WHERE player_name LIKE '%구자욱%' ORDER BY announced_on;
\echo === latest announced per category since 12-01
SELECT category_code, category_name, announced_on, team_code, player_name FROM player_transactions WHERE announced_on >= '2026-12-01' ORDER BY announced_on, category_code;
\echo === recent scrape runs
SELECT scraped_at, status, items_scraped, error_message FROM scrape_source_health WHERE source_name='kbo-player-movements' ORDER BY scraped_at DESC LIMIT 3;
SQL
echo "=== API: 구자욱 in /player-movements"
curl -s 'http://localhost:3651/player-movements?limit=100' | grep -o '{[^{}]*구자욱[^{}]*}' | head -5
}
main </dev/null
