#!/usr/bin/env bash
# One-off read-only (KAN-165): 맥 SSH 역방향 터널로 Ollama가 서버와 app 컨테이너에서 보이는지 확인. 바꾸는 것 없음.
main() {
  cd ~/doo_kbo_scraping_server
  echo "--- listen"; ss -ltn | grep 11434 || echo none
  echo "--- host"; curl -s -m 5 -w ' HTTP %{http_code} %{time_total}s\n' http://172.17.0.1:11434/api/version
  echo "--- app container"
  docker compose -f docker-compose.prod.yml exec -T app node -e "const t=Date.now();fetch('http://host.docker.internal:11434/api/tags').then(r=>r.json()).then(j=>console.log('models',j.models.map(m=>m.name).join(','),(Date.now()-t)+'ms')).catch(e=>console.log('ERR',e.message))"
  echo "--- tunnel sessions"; ss -tn state established '( sport = :22 )' | wc -l
}
main </dev/null
