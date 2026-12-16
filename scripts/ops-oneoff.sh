#!/usr/bin/env bash
# One-off (사용자 승인 2026-12-16 22:41 KST, KAN-163): 2026 시즌 기록을 KBO 요청마다 2분씩 쉬며 다시 받는다.
# 약 3시간 걸려 서버 안에서 백그라운드로 돌리고, 결과는 ~/season_stats_2026_slow.json에 남는다.
# 시작만 하고 바로 끝난다. 진행은 다음 읽기 전용 조회로 본다.
main() {
  cd ~/doo_kbo_scraping_server
  echo "deployed: $(git rev-parse --short HEAD)"
  if pgrep -f 'scrape/season-stats' >/dev/null; then
    echo "season-stats 수동 수집이 이미 돌고 있어 시작하지 않음"
    pgrep -af 'scrape/season-stats' | sed -E 's/X-Admin-Key: [^ ]+/X-Admin-Key: ***/'
    return 0
  fi
  KEY=$(grep '^ADMIN_API_KEY=' .env | cut -d= -f2- | tr -d "'")
  [ -n "$KEY" ] || { echo "ADMIN_API_KEY 없음"; return 1; }
  echo "start: $(date -u +%FT%TZ)"
  setsid nohup curl -s -w '\nHTTP %{http_code} %{time_total}s\n' -X POST \
    -H "X-Admin-Key: $KEY" -H 'Content-Type: application/json' \
    -d '{"seasonYear":2026,"requestDelayMs":120000}' \
    http://localhost:3651/scrape/season-stats >~/season_stats_2026_slow.json 2>&1 </dev/null &
  sleep 20
  if pgrep -f 'scrape/season-stats' >/dev/null; then echo "running"; else echo "ended early:"; cat ~/season_stats_2026_slow.json; fi
  docker compose -f docker-compose.prod.yml logs --since 1m --no-color app | grep -i 'season' | tail -5
}
main </dev/null
