#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): verify KAN-113 deploy (player_transactions table, GET /player-movements, scrape health).
main() {
cd ~/doo_kbo_scraping_server 2>/dev/null || true
psql_q() { docker compose -f docker-compose.prod.yml exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"$1\""; }
echo "== deployed commit"; git log --oneline -1
echo "== migrations (last 3)"; psql_q 'SELECT id, name FROM migrations ORDER BY id DESC LIMIT 3'
echo "== player_transactions"; psql_q '\d player_transactions'; psql_q 'SELECT count(*) FROM player_transactions'
echo "== GET /player-movements"; curl -s -m 20 -w '\nHTTP %{http_code}\n' 'http://localhost:3651/player-movements?limit=3' | head -c 3000; echo
echo "== GET /player-movements?seasonYear=2026&limit=2"; curl -s -m 20 -w '\nHTTP %{http_code}\n' 'http://localhost:3651/player-movements?seasonYear=2026&limit=2' | head -c 2000; echo
echo "== GET /player-movements?seasonYear=abc"; curl -s -m 20 -w '\nHTTP %{http_code}\n' 'http://localhost:3651/player-movements?seasonYear=abc' | head -c 500; echo
echo "== scrape health rows"; psql_q "SELECT source_name, status, finished_at FROM scrape_source_health WHERE source_name='kbo-player-movements' ORDER BY id DESC LIMIT 3" || true
echo "== app log (scheduler/player)"; docker compose -f docker-compose.prod.yml logs --since 30m --no-color app | grep -iE 'player-?movement|error' | tail -20
}
main </dev/null
