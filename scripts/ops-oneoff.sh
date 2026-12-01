#!/usr/bin/env bash
# Read-only (KAN-102): why the maintenance entry notice is not shown in the app.
main() {
cd ~/doo_kbo_scraping_server
psql_q() { docker compose -f docker-compose.prod.yml exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"$1\""; }
echo "== now (UTC)"; date -u
echo "== app_notices"; psql_q 'SELECT id, type, enabled, starts_at, ends_at, min_version, left(title,30) AS title, created_at, updated_at FROM app_notices ORDER BY updated_at DESC LIMIT 20'
for v in 2.1.0 2.1.0+19 2.0.2 ''; do
  echo "== GET /app-notices/active appVersion=$v"
  curl -s -m 10 -w '\nHTTP %{http_code}\n' "http://localhost:3651/app-notices/active?platform=android&appVersion=$v" | head -c 1500; echo
done
echo "== via CloudFront"; curl -s -m 10 -D - -o - 'https://dd4ur987mn56u.cloudfront.net/app-notices/active?platform=android&appVersion=2.1.0' | grep -iE '^HTTP|cache|^x-|notice' | head -12
echo "== app log app-notices (6h)"; docker compose -f docker-compose.prod.yml logs --since 6h --no-color app | grep -i 'app-notices' | tail -30
echo "== app_events entry_notice / app versions (6h)"; psql_q "SELECT app_version, count(*) FROM app_events WHERE occurred_at > now() - interval '6 hours' GROUP BY 1 ORDER BY 2 DESC LIMIT 10" 2>&1 | head -20
}
main </dev/null
