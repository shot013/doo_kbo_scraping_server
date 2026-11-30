#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge).
main() {
cd ~/doo_kbo_scraping_server || exit 1
C=(docker compose -f docker-compose.prod.yml)

echo '##### deployed commit / container start'
git log --oneline -1
"${C[@]}" ps --format '{{.Service}} {{.Status}}'

L=$("${C[@]}" logs --since 2026-11-29T08:30:00Z --no-color app 2>&1)
echo '##### roster scrape lines since 2026-11-29 08:30 UTC'
grep -iE 'roster|player' <<<"$L" | tail -30
echo '##### target warnings'
echo -n 'malformed roster row (LG 이정준): '; grep -c 'Skipping malformed roster row (team=LG, name=이정준)' <<<"$L"
echo -n 'any malformed roster row: '; grep -c 'Skipping malformed roster row' <<<"$L"
echo -n 'Batch upsert failed for season: '; grep -c 'Batch upsert failed for season' <<<"$L"
echo '##### all WARN/ERROR since then (dedup by message, top 30)'
grep -E 'WARN|ERROR' <<<"$L" | sed -E 's/.*(WARN|ERROR)[^[]*//' | sort | uniq -c | sort -rn | head -30
echo '##### done'
}
main </dev/null
