#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): sample raw JSON (round 2: release/military rows, paging) of KBO GetTradeList for KAN-113 parser fixtures.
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
fetch 2026 0 2 1 100
fetch 2026 0 2 2 100
fetch 2026 0 10 1 100
fetch 2026 0 7 1 100
fetch 2026 0 8 1 100
fetch 2026 0 3 1 100
fetch 2026 0 24 1 100
fetch 2025 0 14 1 100
fetch 2025 0 16 1 100
fetch 2025 0 11 1 100
}
main </dev/null
