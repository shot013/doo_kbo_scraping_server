#!/usr/bin/env bash
# 사용자 승인(2026-12-02 16:51 KST): Docker 빌드 캐시만 삭제. 이미지·컨테이너·볼륨(DB)은 건드리지 않는다.
main() {
df -h / | tail -1; docker system df
docker builder prune -af 2>&1 | tail -2
df -h / | tail -1; docker system df
curl -s -o /dev/null -w 'health %{http_code}\n' 'http://localhost:3651/games?limit=1'
}
main </dev/null
