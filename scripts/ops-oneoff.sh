#!/usr/bin/env bash
# One-off read-only (KAN-165): 직전 시험 4개(규정 기본값 / + 팀별 경기 뷰) 결과 요약과 틀린 문항만 읽는다. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T app sh -c 'ps -ef | grep -c "[r]un.js"'
  echo "--- log"; grep -E '^\| ollama' ~/eval_views.log | cut -c1-220; tail -1 ~/eval_views.log | cut -c1-200
  for L in 20261217-qd-main 20261217-qd-holdout 20261217-views-main 20261217-views-holdout; do
    echo "--- fails $L"
    docker compose -f docker-compose.prod.yml exec -T app sh -c "cat /tmp/eval/eval/ask-record/results/$L.json 2>/dev/null" | docker compose -f docker-compose.prod.yml exec -T app node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{if(!s)return console.log('no json');const j=JSON.parse(s);for(const o of j.outcomes){if(!o.pass||/team_games/.test(o.sql||''))console.log('@@',o.id,o.pass?'PASS':'FAIL',o.repaired?'repaired':'','|',o.reason||'','|',(o.sql||o.raw||'').replace(/\\s+/g,' ').slice(0,300))}})"
  done
}
main </dev/null
