#!/usr/bin/env bash
# One-off read-only (KAN-165): 직전 시험(오류 때 다시 묻기) 결과 json에서 틀린 문항만 읽는다. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  for L in 20261217-repair-main 20261217-repair-holdout; do
    echo "--- fails $L"
    docker compose -f docker-compose.prod.yml exec -T app sh -c "cat /tmp/eval/eval/ask-record/results/$L.json 2>/dev/null" | docker compose -f docker-compose.prod.yml exec -T app node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{if(!s)return console.log('no json');const j=JSON.parse(s);for(const o of j.outcomes){if(!o.pass)console.log('@@',o.id,'|',o.reason||'','|',(o.sql||o.raw||'').replace(/\\s+/g,' ').slice(0,400))}})"
  done
}
main </dev/null
