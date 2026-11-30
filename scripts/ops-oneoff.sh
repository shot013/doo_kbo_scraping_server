#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): KAN-41/43 post-deploy check.
main() {
cd ~/doo_kbo_scraping_server || exit 1
C=(docker compose -f docker-compose.prod.yml)
PSQL() { "${C[@]}" exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"$1\""; }

echo '##### deployed commit / containers'
git log --oneline -1
"${C[@]}" ps --format '{{.Service}} {{.Status}}'

echo '##### pg_stat_statements'
PSQL "SHOW shared_preload_libraries"
PSQL "SELECT extname, extversion FROM pg_extension WHERE extname = 'pg_stat_statements'"
PSQL "SELECT bucket_start, bucket_minutes, COUNT(*) AS queries, SUM(calls) AS calls FROM db_query_metrics GROUP BY 1, 2 ORDER BY 1 DESC LIMIT 5"
PSQL "SELECT COUNT(*) AS db_queries FROM db_queries"
PSQL "SELECT bucket_minutes, COUNT(*) FROM request_metrics GROUP BY 1"

echo '##### app log (metrics, warn/error since deploy)'
"${C[@]}" logs --since 15m --no-color app 2>&1 | sed -E 's/\x1b\[[0-9;]*m//g' | grep -E 'DbMetrics|pg_stat|WARN|ERROR' | tail -20

echo '##### admin API (status, body head)'
KEY=$(grep '^ADMIN_API_KEY=' .env | cut -d= -f2- | tr -d "'")
for p in '/admin/db/queries?limit=3' '/admin/db/timeseries' '/admin/overview' '/admin/app/meta' '/admin/app/starts' '/admin/app/screens' '/admin/app/actions' '/admin/app/errors' '/admin/server/endpoints'; do
  echo "--- GET $p"
  curl -s -H "X-Admin-Key: $KEY" -w '\n[%{http_code}]\n' "http://localhost:3651$p" | cut -c1-700
done
echo -n 'unauthenticated /admin/db/queries: '; curl -s -o /dev/null -w '%{http_code}\n' 'http://localhost:3651/admin/db/queries'
echo '##### done'
}
main </dev/null
