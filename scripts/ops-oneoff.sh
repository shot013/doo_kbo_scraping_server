#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): KAN-41 app-query filter check after release #120 (all query texts).
main() {
cd ~/doo_kbo_scraping_server || exit 1
C=(docker compose -f docker-compose.prod.yml)
KEY=$(grep '^ADMIN_API_KEY=' .env | cut -d= -f2- | tr -d "'\"")
B='http://localhost:3651'

echo '##### deployed commit / containers'
git log --oneline -1
"${C[@]}" ps --format '{{.Service}} {{.Status}}'

echo '##### /admin/db/queries?limit=100 (queries containing filtered words)'
BODY=$(curl -s -H "X-Admin-Key: $KEY" "$B/admin/db/queries?limit=100")
echo "$BODY" | cut -c1-300
echo
echo -n 'item count: '; echo "$BODY" | grep -o '"queryId"' | wc -l
echo -n 'noise matches (db_queries|db_query_metrics|pg_catalog|pg_stat|information_schema): '
echo "$BODY" | grep -oiE 'db_query_metrics|db_queries|pg_catalog|pg_stat_statements|information_schema' | sort | uniq -c
echo
echo '##### context of noise matches'
echo "$BODY" | grep -oiE '.{0,250}(db_query_metrics|information_schema).{0,150}'
echo '##### all query texts'
echo "$BODY" | grep -oE '"query":"([^"\\]|\\.){0,110}' | sed -E 's/\\n/ /g;s/ +/ /g'
echo -n 'timeseries: '; curl -s -o /dev/null -w '%{http_code}\n' -H "X-Admin-Key: $KEY" "$B/admin/db/timeseries"
echo -n 'overview: '; curl -s -o /dev/null -w '%{http_code}\n' -H "X-Admin-Key: $KEY" "$B/admin/overview"
echo '##### app log warn/error since deploy'
"${C[@]}" logs --since 15m --no-color app 2>&1 | sed -E 's/\x1b\[[0-9;]*m//g' | grep -E 'DbMetrics|WARN|ERROR' | tail -10
echo '##### done'
}
main </dev/null
