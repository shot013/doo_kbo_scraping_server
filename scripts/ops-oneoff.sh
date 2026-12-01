#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): KAN-100 post-deploy check of app notices API.
main() {
cd ~/doo_kbo_scraping_server || exit 1
KEY=$(grep '^ADMIN_API_KEY=' .env | cut -d= -f2- | tr -d "'")
echo "== deployed"; git log --oneline -1
echo "== GET /app-notices/active"
curl -s -i 'http://localhost:3651/app-notices/active?platform=android&appVersion=2.1.0' | grep -iE '^HTTP|^cache-control|notice'; echo
echo "== GET /app-notices/active?platform=web (expect 400)"
curl -s -w '\nHTTP %{http_code}\n' 'http://localhost:3651/app-notices/active?platform=web'; echo
echo "== GET /admin/app-notices without key (expect 401)"
curl -s -o /dev/null -w 'HTTP %{http_code}\n' 'http://localhost:3651/admin/app-notices'
echo "== GET /admin/app-notices with key"
curl -s -w '\nHTTP %{http_code}\n' -H "X-Admin-Key: $KEY" 'http://localhost:3651/admin/app-notices'; echo
echo "== table and migration"
docker compose -f docker-compose.prod.yml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) FROM app_notices" -c "SELECT name FROM migrations ORDER BY id DESC LIMIT 2"'
echo "== app errors since deploy"
docker compose -f docker-compose.prod.yml logs --since 15m --no-color app | grep -iE 'error|exception' | tail -10
echo "== memory"; docker stats --no-stream --format '{{.Name}} {{.MemUsage}}'
}
main </dev/null
