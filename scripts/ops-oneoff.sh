#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): KAN-80 which season the KBO pages show off-season.
main() {
cd ~/doo_kbo_scraping_server || exit 1
UA='Mozilla/5.0'
P='cphContents_cphContents_cphContents_'
for URL in \
  'https://www.koreabaseball.com/Record/TeamRank/TeamRank.aspx' \
  'https://www.koreabaseball.com/Record/Player/HitterBasic/Basic1.aspx' \
  'https://www.koreabaseball.com/Record/Player/PitcherBasic/Basic1.aspx'; do
  echo "##### $URL"
  H=$(curl -s -m 20 -A "$UA" "$URL")
  echo -n 'bytes: '; echo -n "$H" | wc -c
  echo '--- ids containing Season/Year/Date/Series'
  echo "$H" | grep -oE 'id="[^"]*(Season|Year|year|Date|date|Series)[^"]*"' | sort -u | head -30
  echo '--- selected options'
  echo "$H" | grep -oE '<option[^>]*selected[^>]*>[^<]*' | head -20
  echo '--- lines with 2025/2026/2027 (first 15)'
  echo "$H" | grep -nE '20(25|26|27)' | grep -vE 'script src|\.css|\.js' | cut -c1-220 | head -15
done
echo '##### DB: games per season (regular) first/last date'
docker compose -f docker-compose.prod.yml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT season_year, series, MIN(game_date), MAX(game_date), COUNT(*) FROM games GROUP BY 1,2 ORDER BY 1,2"'
echo '##### done'
}
main </dev/null
