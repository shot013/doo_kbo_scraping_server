#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge). KAN-72 admin server scope check after deploy: GET only, no data is written.
main() {
cd ~/doo_kbo_scraping_server || exit 1
KEY=$(grep '^ADMIN_API_KEY=' .env | cut -d= -f2- | tr -d "'\"")
B=http://localhost:3651
G() { curl -s -H "X-Admin-Key: $KEY" "$B$1"; }

echo '##### deployed commit'
git log --oneline -1
for range in '' 'from=2026-11-23T15:00:00Z&to=2026-11-30T15:00:00Z'; do
  echo "##### range: ${range:-default 24h}"
  G "/admin/server/endpoints?scope=app&$range" > /tmp/k72_app.json
  G "/admin/server/endpoints?scope=all&$range" > /tmp/k72_all.json
  G "/admin/server/endpoints?$range" > /tmp/k72_def.json
  G "/admin/overview?$range" > /tmp/k72_ov.json
  G "/admin/server/errors?scope=app&$range" > /tmp/k72_err_app.json
  G "/admin/server/errors?scope=all&$range" > /tmp/k72_err_all.json
  G "/admin/server/status-codes?$range" > /tmp/k72_sc.json
  python3 - <<'PY'
import json, collections
L = lambda n: json.load(open(f'/tmp/k72_{n}.json'))
app, all_, de, ov = L('app'), L('all'), L('def'), L('ov')
ea, el, sc = L('err_app'), L('err_all'), L('sc')
print('app   scope', app.get('scope'), 'total', app['totals']['requestCount'], 'rows', len(app['items']), 'non-app rows', sum(1 for i in app['items'] if i['category'] != 'app'))
print('def   scope', de.get('scope'), 'total', de['totals']['requestCount'])
print('all   scope', all_.get('scope'), 'total', all_['totals']['requestCount'], 'rows', len(all_['items']))
c = collections.Counter()
for i in all_['items']:
    c[i['category']] += i['requestCount']
print('all by category', dict(c))
print('overview scope', ov.get('scope'), 'server.requestCount', ov['server']['requestCount'], 'equals app total:', ov['server']['requestCount'] == app['totals']['requestCount'])
print('errors app total', ea['total'], 'all total', el['total'], 'app categories', sorted({d['category'] for d in ea['data']}))
print('status-codes scope', sc.get('scope'), 'codes', sorted({i['statusCode'] for i in sc['items']}))
print('top app rows', [(i['method'], i['route'], i['requestCount']) for i in app['items'][:6]])
PY
done
echo -n 'invalid scope: '; curl -s -o /dev/null -w '%{http_code}\n' -H "X-Admin-Key: $KEY" "$B/admin/server/endpoints?scope=admin"
rm -f /tmp/k72_*.json
echo '##### done'
}
main </dev/null
