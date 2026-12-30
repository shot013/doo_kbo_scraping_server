#!/usr/bin/env bash
# KAN-187 배포 확인 (읽기 전용 GET). 공개 로그라 질문 글·SQL·답은 출력하지 않고 건수만 낸다.
set -u
main() {
  cd ~/doo_kbo_scraping_server || exit 1
  local base=http://localhost:3651/admin/ask-record
  echo "no login: $(curl -s -o /dev/null -w '%{http_code}' "$base/summary")"
  ADMIN_KEY=$(grep '^ADMIN_API_KEY=' .env | cut -d= -f2- | tr -d "'") python3 - <<'PY'
import collections, json, os, urllib.request
BASE = 'http://localhost:3651/admin/ask-record'
R = 'from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z'
def get(path):
    req = urllib.request.Request(BASE + path, headers={'X-Admin-Key': os.environ['ADMIN_KEY']})
    with urllib.request.urlopen(req, timeout=20) as r:
        text = r.read().decode()
        return json.loads(text), r.headers.get('Cache-Control'), 'install' in text.lower()
try:
    s, cc, leak = get('/summary?' + R)
    print('summary', json.dumps(s['totals']), 'models', len(s['models']), cc, 'install-field', leak)
    items, page = [], 1
    while True:
        d, cc, leak = get(f'/questions?{R}&limit=100&page={page}')
        items += d['data']
        if page >= d['totalPages']: break
        page += 1
    print('list', len(items), 'total', d['total'], json.dumps(d['counts']), cc, 'install-field', leak)
    n, _, _ = get('/questions/next?' + R)
    print('next', 'found' if n['item'] else 'null')
    tables, diff = collections.Counter(), 0
    for i in [x for x in items if x['gradable']][:20]:
        q, _, _ = get('/questions/' + i['id'])
        t = q['table']
        tables[f"{q['status']}/{t['status'] if t else 'none'}"] += 1
        if t and t['status'] == 'OK' and t['rowCount'] != q['rowCountThen']: diff += 1
    print('detail', dict(tables), 'row count differs', diff)
except Exception as e:
    print('failed', type(e).__name__, getattr(e, 'code', ''))
PY
  docker compose -f docker-compose.prod.yml logs --since 10m --no-color app | grep -cE ' ERROR ' || true
}
main </dev/null
