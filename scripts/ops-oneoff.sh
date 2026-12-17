#!/usr/bin/env bash
# One-off read-only (KAN-165): 맥 로컬 모델 비교 시험 결과 읽기. 바꾸는 것 없음.
main() {
  cd ~/doo_kbo_scraping_server
  if pgrep -f 'eval/ask-record/src/run.js' >/dev/null; then echo "eval: running"; else echo "eval: finished"; fi
  echo "--- fails"; grep -E ' FAIL ' ~/eval_20261217.log | grep -v '^gold' | cut -c1-160
  echo "--- summary"; tail -8 ~/eval_20261217.log
  echo "--- qwen failed sql"
  docker compose -f docker-compose.prod.yml exec -T app sh -c 'cat /tmp/eval/eval/ask-record/results/20261217-mac.json 2>/dev/null' |
    docker compose -f docker-compose.prod.yml exec -T app node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{if(!s)return console.log('no json');const j=JSON.parse(s);for(const o of j.outcomes){if(o.model==='ollama:qwen2.5-coder:7b'&&!o.pass)console.log(o.id,'|',o.question,'|',o.reason,'|',(o.sql||o.raw||'').replace(/\s+/g,' ').slice(0,260))}})"
}
main </dev/null
