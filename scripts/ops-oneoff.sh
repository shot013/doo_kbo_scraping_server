#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): sample raw JSON of KBO GetTradeList for KAN-113 parser fixtures.
main() {
UA='Mozilla/5.0'
KBO=https://www.koreabaseball.com
fetch() { # seasonId monthId bdSc pageNo listCount
  sleep 2
  echo "== season=$1 month=$2 bdSc=$3 page=$4 list=$5"
  curl -s -m 20 -A "$UA" -X POST \
    -H 'Content-Type: application/x-www-form-urlencoded; charset=UTF-8' -H 'X-Requested-With: XMLHttpRequest' \
    -H "Referer: $KBO/Player/Trade.aspx" \
    --data "seasonId=$1&monthId=$2&bdSc=$3&teamName=&searchIf=&pageNo=$4&listCount=$5" \
    "$KBO/ws/Player.asmx/GetTradeList" | head -c 30000
  echo
}
fetch 2026 0 11 1 20
fetch 2026 0 16 1 20
fetch 2026 0 13 1 20
fetch 2026 0 14 1 20
fetch 2026 0 15 1 20
fetch 2025 0 15 1 20
fetch 2025 0 13 1 100
fetch 2026 11 '' 1 100
fetch 2025 0 12 1 20
fetch 2025 0 17 1 20
}
main </dev/null
