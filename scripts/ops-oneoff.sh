#!/usr/bin/env bash
# One-off read-only (KAN-165): 지시문 보완판 qwen 7b 시험 결과 읽기. 바꾸는 것 없음.
main() {
  cd ~/doo_kbo_scraping_server
  grep -E '^\| ' ~/eval_qwen7b_v2.log | cut -c1-220
  docker compose -f docker-compose.prod.yml exec -T app sh -c 'cat /tmp/eval/eval/ask-record/results/20261217-qwen7b-v2.json' |
    docker compose -f docker-compose.prod.yml exec -T app node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);for(const o of j.outcomes){if(!o.pass)console.log(o.id,'|',o.reason,'|',(o.sql||o.raw||'').replace(/\s+/g,' ').slice(0,300))}})"
}
main </dev/null
