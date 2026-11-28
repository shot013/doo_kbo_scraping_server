#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge).
main() {
cd ~/doo_kbo_scraping_server || exit 1
C=(docker compose -f docker-compose.prod.yml)

echo '##### deployed commit'
git log --oneline -1

echo '##### (1) KS games 6,7 status'
"${C[@]}" exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT id, game_date, status, updated_at FROM games WHERE series = '"'"'KOREAN_SERIES'"'"' AND season_year = 2026 ORDER BY game_date;"'

echo '##### (2) postseason / games scrape log lines (last 3h, UTC)'
"${C[@]}" logs --since 3h --no-color app 2>&1 | grep -E 'Marked unplayed postseason game|postseason|GameScrape|games' | tail -40
echo -n 'Marked unplayed count: '
"${C[@]}" logs --since 3h --no-color app 2>&1 | grep -c 'Marked unplayed postseason game'

echo '##### (3) invalid status query'
for q in 'status=CANCELED' 'status=CANCELLED' 'limit=1'; do
  printf '%s -> ' "$q"; curl -s -o /tmp/ops_body -w '%{http_code}\n' "http://localhost:3651/games?${q}"; head -c 300 /tmp/ops_body; echo
done
rm -f /tmp/ops_body
echo '##### done'
}
main </dev/null
