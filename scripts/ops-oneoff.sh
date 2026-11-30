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
echo -n 'first log line: '; sed -E 's/\x1b\[[0-9;]*m//g' <<<"$("${C[@]}" logs --no-color app 2>&1 | head -1)"
echo '##### all WARN/ERROR since app start (11/28 12:35 UTC), by scraper/message'
A=$("${C[@]}" logs --no-color app 2>&1)
sed -E 's/\x1b\[[0-9;]*m//g' <<<"$A" | grep -E ' (WARN|ERROR) ' | sed -E 's/.* (WARN|ERROR) +/\1 /' | sort | uniq -c | sort -rn | head -40
echo '##### scrape summary lines per run (games/season/game-stats), last 12'
grep -E 'GameStat|game-stat|Summary|LineScore|BoxScore' <<<"$A" | sed -E 's/\x1b\[[0-9;]*m//g' | tail -12
echo '##### KS 6,7 status'
"${C[@]}" exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT id, status, updated_at FROM games WHERE id IN ('"'"'20261110SSKT0'"'"','"'"'20261111SSKT0'"'"');"'
echo '##### done'
}
main </dev/null
