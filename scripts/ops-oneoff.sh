#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): KAN-80 post-deploy check (default season, cron logs).
main() {
cd ~/doo_kbo_scraping_server || exit 1
C=(docker compose -f docker-compose.prod.yml)
B='http://localhost:3651'
echo '##### deployed commit / containers'
git log --oneline -1
"${C[@]}" ps --format '{{.Service}} {{.Status}}'
echo '##### CURRENT_SEASON_YEAR set? (value hidden)'
grep -q '^CURRENT_SEASON_YEAR=..*' .env && echo yes || echo no
for P in '/standings?limit=1' '/teams' '/records/batters?limit=1' '/season-stats/batters?limit=1' '/players?limit=1'; do
  echo "##### GET $P"
  curl -s -w '\nHTTP %{http_code}\n' "$B$P" | cut -c1-300
done
echo '##### seasonYear in /standings default vs 2026'
curl -s "$B/standings?limit=1" | grep -o '"seasonYear":[0-9]*' | head -1
echo '##### app log warn/error since deploy'
"${C[@]}" logs --since 20m --no-color app 2>&1 | sed -E 's/\x1b\[[0-9;]*m//g' | grep -E 'WARN|ERROR|Season' | tail -15
echo '##### done'
}
main </dev/null
