#!/usr/bin/env bash
# 사용자 승인(2026-12-02 16:39 KST): dockerd 메모리 정리를 위해 docker 서비스 재시작. 데이터·설정은 바꾸지 않는다.
main() {
cd ~/doo_kbo_scraping_server
C="docker compose -f docker-compose.prod.yml"
mem() { free -m | sed -n 2,3p; ps -o rss=,comm= -C dockerd | awk '{print "dockerd rss="int($1/1024)"MB"}'; awk '/VmSwap/{print "dockerd swap="int($2/1024)"MB"}' /proc/$(pgrep -x dockerd)/status; }
echo "== before"; mem
echo "== docker info"; docker version --format 'server={{.Server.Version}}'; sudo -n cat /etc/docker/daemon.json 2>/dev/null || echo "(no daemon.json)"
echo "== container log sizes"; sudo -n sh -c 'du -sh /var/lib/docker/containers/*/*-json.log' 2>/dev/null
echo "== docker disk"; docker system df
echo "== running backfill?"; ps aux | grep -c '[b]ackfill' || true
echo "== restart docker $(date -u +%T)"
sudo -n systemctl restart docker || { echo "restart failed"; exit 1; }
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' 'http://localhost:3651/games?limit=1'); [ "$code" = 200 ] && break; sleep 4
done
echo "health after ${i} tries: $code $(date -u +%T)"
$C ps
echo "== after"; mem
}
main </dev/null
