#!/usr/bin/env bash
# One-off (user-approved 2026-12-02 11:07 KST "수집 지금 진행하자"): run POST /scrape/player-movements once in production after KAN-123 deploy, then read-only checks.
main() {
cd ~/doo_kbo_scraping_server
KEY=$(grep '^ADMIN_API_KEY=' .env | cut -d= -f2- | tr -d "'")
psql_q() { docker compose -f docker-compose.prod.yml exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"$1\""; }
echo "== POST /scrape/player-movements"
curl -s -m 600 -w '\nHTTP %{http_code} %{time_total}s\n' -X POST -H "X-Admin-Key: $KEY" http://localhost:3651/scrape/player-movements | head -c 2000; echo
echo "== counts"; psql_q 'SELECT category_code, category_name, count(*), min(announced_on), max(announced_on) FROM player_transactions GROUP BY 1,2 ORDER BY 1'
echo "== health"; curl -s -H "X-Admin-Key: $KEY" 'http://localhost:3651/scrape-source-health?limit=50' | grep -o '{[^{}]*kbo-player-movements[^{}]*}' | head -3
echo "== new types (2026 season)"; curl -s -m 20 'http://localhost:3651/player-movements?seasonYear=2026' | grep -o '"type":"\(registration\|reinstatement\|rehab\)","category":"[^"]*"' | sort | uniq -c
echo "== totals"; curl -s -m 20 'http://localhost:3651/player-movements?limit=1' | grep -o '"total":[0-9]*\|"lastScrapedAt":"[^"]*"'
echo "== app log"; docker compose -f docker-compose.prod.yml logs --since 15m --no-color app | grep -iE 'player|error|warn' | grep -v RouterExplorer | tail -20
}
main </dev/null
