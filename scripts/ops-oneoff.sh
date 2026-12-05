main() {
  # 읽기 전용 GET만. 공개 저장소 로그라 설치 id와 기록 내용은 출력하지 않는다.
  cd ~/doo_kbo_scraping_server
  KEY=$(grep '^ADMIN_API_KEY=' .env | cut -d= -f2- | tr -d "'")
  B=http://localhost:3651
  FROM=$(date -u -d '-30 days' +%FT%TZ)
  for u in /admin/app/installs /admin/app/installs/00000000-0000-4000-8000-000000000000 /admin/app/installs/00000000-0000-4000-8000-000000000000/events; do
    echo "no token $u -> $(curl -s -o /dev/null -w '%{http_code}' $B$u)"
  done
  L=$(curl -s -H "X-Admin-Key: $KEY" "$B/admin/app/installs?from=$FROM&limit=100")
  echo "installs total: $(echo "$L" | grep -o '"total":[0-9]*')"
  S=$(curl -s -H "X-Admin-Key: $KEY" "$B/admin/app/starts?from=$FROM")
  echo "starts userCount: $(echo "$S" | grep -o '"userCount":[0-9]*' | head -1)"
  ID=$(echo "$L" | grep -o '"installId":"[0-9a-f-]*"' | head -1 | cut -d'"' -f4)
  LU=$(echo "$L" | grep -o '"lastUsedAt":"[^"]*"' | head -1)
  SUM=$(curl -s -w '\n%{http_code}' -H "X-Admin-Key: $KEY" "$B/admin/app/installs/$ID")
  echo "summary status: $(echo "$SUM" | tail -1), same lastUsedAt as list: $(echo "$SUM" | grep -qF "$LU" && echo yes || echo no), keys: $(echo "$SUM" | head -1 | grep -o '"[a-zA-Z]*":' | tr -d '":' | tr '\n' ' ')"
  EV=$(curl -s -w '\n%{http_code}' -H "X-Admin-Key: $KEY" "$B/admin/app/installs/$ID/events")
  echo "events status: $(echo "$EV" | tail -1), items: $(echo "$EV" | head -1 | grep -o '"occurredAt"' | wc -l), $(echo "$EV" | head -1 | grep -o '"has[A-Za-z]*":[a-z]*' | tr '\n' ' ')"
  E=$(curl -s -H "X-Admin-Key: $KEY" "$B/admin/app/errors?from=$FROM&limit=5")
  echo "errors with installId: $(echo "$E" | grep -o '"installId":"' | wc -l) of $(echo "$E" | grep -o '"occurredAt"' | wc -l)"
  echo "bad id -> $(curl -s -o /dev/null -w '%{http_code}' -H "X-Admin-Key: $KEY" $B/admin/app/installs/xyz)"
  docker compose -f docker-compose.prod.yml logs --since 15m --no-color app | grep -ciE ' error |exception' || true
}
main </dev/null
