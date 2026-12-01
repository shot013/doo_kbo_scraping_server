#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): KAN-94 post-deploy check of GET /admin/scrape/status.
main() {
cd ~/doo_kbo_scraping_server || exit 1
KEY=$(grep '^ADMIN_API_KEY=' .env | cut -d= -f2- | tr -d "'")
echo "== GET /admin/scrape/status"
curl -s -w '\nHTTP %{http_code}\n' -H "X-Admin-Key: $KEY" 'http://localhost:3651/admin/scrape/status'
echo "== without key"
curl -s -o /dev/null -w 'HTTP %{http_code}\n' 'http://localhost:3651/admin/scrape/status'
}
main </dev/null
