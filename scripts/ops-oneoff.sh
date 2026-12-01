#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): KAN-81 post-deploy check of records and qualified flags.
main() {
cd ~/doo_kbo_scraping_server || exit 1
KEY=$(grep '^ADMIN_API_KEY=' .env | cut -d= -f2- | tr -d "'")
echo "== deployed"; git log --oneline -1
echo "== GET /records/batters?limit=3"
curl -s -w '\nHTTP %{http_code}\n' 'http://localhost:3651/records/batters?limit=3' | head -c 1500; echo
echo "== GET /records/pitchers?limit=3"
curl -s -w '\nHTTP %{http_code}\n' 'http://localhost:3651/records/pitchers?limit=3' | head -c 1500; echo
echo "== qualified counts"
docker compose -f docker-compose.prod.yml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT '"'"'batting'"'"' k, season_year, count(*) FILTER (WHERE qualified) q, count(*) n, max(updated_at) FROM season_batting_stats GROUP BY season_year UNION ALL SELECT '"'"'pitching'"'"', season_year, count(*) FILTER (WHERE qualified), count(*), max(updated_at) FROM season_pitching_stats GROUP BY season_year ORDER BY 1,2" -c "SELECT team_code, games_played FROM standings WHERE season_year=2026 ORDER BY team_code"'
echo "== scrape health kbo-season-stats"
curl -s -H "X-Admin-Key: $KEY" 'http://localhost:3651/scrape-source-health?limit=50' | tr '{' '\n' | grep 'kbo-season-stats' | head -3
echo "== logs"
docker compose -f docker-compose.prod.yml logs --since 2h --no-color app | grep -i 'season' | tail -10
}
main </dev/null
