#!/usr/bin/env bash
# One-off read-only (KAN-165): qwen 7b 비교 시험 결과 읽기. 바꾸는 것 없음.
main() {
  cd ~/doo_kbo_scraping_server
  echo "--- procs"; docker compose -f docker-compose.prod.yml exec -T app sh -c 'ps -ef | grep "[r]un.js" | cut -c1-150'
  echo "--- summary"; tail -6 ~/eval_qwen7b.log
  echo "--- fails"
  docker compose -f docker-compose.prod.yml exec -T app sh -c 'cat /tmp/eval/eval/ask-record/results/20261217-qwen7b.json 2>/dev/null' |
    docker compose -f docker-compose.prod.yml exec -T app node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{if(!s)return console.log('no json');const j=JSON.parse(s);for(const o of j.outcomes){if(!o.pass)console.log(o.id,'|',o.question,'|',o.reason,'|',(o.sql||o.raw||'').replace(/\s+/g,' ').slice(0,260))}})"
}
main </dev/null
