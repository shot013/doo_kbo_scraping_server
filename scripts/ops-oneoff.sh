#!/usr/bin/env bash
# One-off read-only (KAN-165): 지시문 4판 qwen 7b 시험 결과 전체(문항별 답) 읽기. 바꾸는 것 없음.
main() {
  cd ~/doo_kbo_scraping_server
  echo "--- procs"; docker compose -f docker-compose.prod.yml exec -T app sh -c 'ps -ef | grep "[r]un.js" | cut -c1-120'
  echo "--- log"; grep -E '^\| |example' ~/eval_qwen7b_v4.log | cut -c1-220; tail -3 ~/eval_qwen7b_v4.log | cut -c1-200
  echo "--- outcomes"
  docker compose -f docker-compose.prod.yml exec -T app sh -c 'cat /tmp/eval/eval/ask-record/results/20261217-qwen7b-v4.json 2>/dev/null' |
    docker compose -f docker-compose.prod.yml exec -T app node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{if(!s)return console.log('no json');const j=JSON.parse(s);for(const o of j.outcomes){console.log('@@',o.id,'|',o.pass?'PASS':'FAIL','|',o.latencyMs??o.ms??'','|',o.reason||'','|',(o.sql||o.raw||'').replace(/\s+/g,' ').slice(0,400))}})"
}
main </dev/null
