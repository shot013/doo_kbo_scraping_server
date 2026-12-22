#!/usr/bin/env bash
# One-off read-only (KAN-167): 지시문 전후 qwen 7b 시험 결과 모으기. 읽기만 한다. 1797904431
main() {
  cd ~/doo_kbo_scraping_server
  C="docker compose -f docker-compose.prod.yml exec -T app"
  echo "--- running?"; $C sh -c 'ps -ef | grep -c "[r]un.js"'
  echo "--- progress"; grep -c " PASS \| FAIL " ~/eval_kan167_v2.log
  echo "--- loaded"; $C node -e "fetch('http://host.docker.internal:11434/api/ps').then(r=>r.json()).then(j=>console.log(j.models.map(m=>m.name+' until '+m.expires_at).join(' | ')))"
  echo "--- scores"; grep -E '^\| ollama' ~/eval_kan167_v2.log | cut -c1-400
  for V in v2; do for S in main holdout blind gen; do
    L=20261222-$V-$S
    echo "--- fails $L"
    $C sh -c "cat /tmp/eval-$V/eval/ask-record/results/$L.json 2>/dev/null" | $C node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{if(!s)return console.log('no json');const j=JSON.parse(s);for(const o of j.outcomes){if(!o.pass)console.log('@@',o.id,o.repaired?'repaired':'','|',o.reason||'','|',(o.sql||o.raw||'').replace(/\\s+/g,' ').slice(0,260))}})"
  done; done
}
main </dev/null
