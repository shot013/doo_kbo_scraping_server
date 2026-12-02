#!/usr/bin/env bash
# Read-only (KAN-123): GET /player-movements after deploy (category, counted, types).
main() {
cd ~/doo_kbo_scraping_server
echo "== git"; git log --oneline -1
for q in '' 'seasonYear=2026'; do
  echo "== GET /player-movements?$q"
  curl -s -m 15 "http://localhost:3651/player-movements?$q" -o /tmp/pm.json -w 'HTTP %{http_code}\n'
  python3 - <<'PY'
import json,collections
d=json.load(open('/tmp/pm.json'))
m=d['movements']
print('seasonYear',d['seasonYear'],'from',d['from'],'to',d['to'],'total',d['total'],'lastScrapedAt',d['lastScrapedAt'])
print('keys',sorted(m[0].keys()) if m else None)
print('types',collections.Counter((x['type'],x.get('category'),x.get('counted')) for x in m).most_common(30))
print('first',json.dumps(m[0],ensure_ascii=False) if m else None)
PY
done
}
main </dev/null
