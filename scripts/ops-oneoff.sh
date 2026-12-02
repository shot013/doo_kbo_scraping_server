#!/usr/bin/env bash
# One-off read-only (KAN-123): sample raw JSON of KBO GetTradeList for bdSc 5, 9, 21, 23 (new categories). bdSc 5 again in a small page (100 rows was cut).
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
    "$KBO/ws/Player.asmx/GetTradeList" | head -c 60000
  echo
}
fetch 2026 0 5 1 10
fetch 2025 0 5 1 10
}
main </dev/null
