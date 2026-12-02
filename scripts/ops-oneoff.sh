#!/usr/bin/env bash
# Read-only (KAN-123): GET /player-movements after fa_eligible deploy.
main() {
cd ~/doo_kbo_scraping_server
git log --oneline -1
curl -s -m 15 "http://localhost:3651/player-movements" -o /tmp/pm.json -w 'HTTP %{http_code}\n'
python3 - <<'PY'
import json,collections
d=json.load(open('/tmp/pm.json'))
m=d['movements']
print('seasonYear',d['seasonYear'],'total',d['total'])
print(collections.Counter((x['type'],x['direction'],x['counted']) for x in m).most_common())
print([json.dumps(x,ensure_ascii=False) for x in m if x['type']=='fa_eligible'][:2])
PY
}
main </dev/null
