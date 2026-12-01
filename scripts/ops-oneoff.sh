#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): KAN-80 season <select> blocks of KBO record pages (for test fixtures).
main() {
UA='Mozilla/5.0'
for URL in \
  'https://www.koreabaseball.com/Record/TeamRank/TeamRank.aspx' \
  'https://www.koreabaseball.com/Record/Player/HitterBasic/Basic1.aspx' \
  'https://www.koreabaseball.com/Record/Player/PitcherBasic/Basic1.aspx'; do
  echo "##### $URL"
  curl -s -m 20 -A "$UA" "$URL" | tr -d '\r' | awk '/<select[^>]*(ddlYear|ddlSeason)/{p=1} p{print} p&&/<\/select>/{p=0}' | head -60
done
echo '##### done'
}
main </dev/null
