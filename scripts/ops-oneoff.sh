#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): verify first scheduled kbo-player-movements run at 10:00 KST 2026-12-02. KAN-113.
main() {
cd ~/doo_kbo_scraping_server
KEY=$(grep '^ADMIN_API_KEY=' .env | cut -d= -f2- | tr -d "'")
psql_q() { docker compose -f docker-compose.prod.yml exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"$1\""; }
echo "== health"; curl -s -H "X-Admin-Key: $KEY" 'http://localhost:3651/scrape-source-health?limit=100' | grep -o '{[^{}]*kbo-player-movements[^{}]*}' | head -3
echo "== counts"; psql_q 'SELECT count(*), max(updated_at), max(created_at), max(announced_on) FROM player_transactions'
echo "== status"; curl -s -H "X-Admin-Key: $KEY" 'http://localhost:3651/admin/scrape/status' | grep -o '{[^{}]*kbo-player-movements[^{}]*}' | head -1
echo "== GET"; curl -s -m 20 -w '\nHTTP %{http_code}\n' 'http://localhost:3651/player-movements?limit=1' | grep -o '"total":[0-9]*\|"lastScrapedAt":"[^"]*"\|HTTP [0-9]*'
echo "== app log"; docker compose -f docker-compose.prod.yml logs --since 2h --no-color app | grep -iE 'PlayerTransaction|PlayerMovement|error' | grep -v RouterExplorer | tail -10
}
main </dev/null
