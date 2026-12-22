#!/usr/bin/env bash
# One-off (KAN-167): kbo-sql:v2 교체 확인. 모델 이름, 올라온 모델, 시험용 질문 4개(직접 만든 질문, 시험용 설치 id).
main() {
  cd ~/doo_kbo_scraping_server
  C="docker compose -f docker-compose.prod.yml exec -T app"
  echo "--- model"; $C sh -c 'echo "$LOCAL_SQL_MODEL_NAME"; grep -c player_moves dist/src/modules/ask-record/domain/sql-prompt.js 2>/dev/null || grep -c player_moves dist/modules/ask-record/domain/sql-prompt.js'
  $C node -e "fetch('http://host.docker.internal:11434/api/ps').then(r=>r.json()).then(j=>console.log('loaded',j.models.map(m=>m.name).join(',')))"
  docker compose -f docker-compose.prod.yml ps --format '{{.Service}} {{.Status}}'
  $C node -e "
(async()=>{for(const q of ['올해 타율 1위 누구야?','키움이 이번 겨울 데려온 선수는?','KIA 타자 볼넷 많은 순서로 3명 알려줘','구자욱 지금 어느 팀이야?']){const t=Date.now();const r=await fetch('http://localhost:'+(process.env.PORT||3651)+'/ask-record',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({installId:'00000000-0000-4000-8000-000000000167',question:q})});const b=await r.text();console.log('@@',r.status,Date.now()-t,'ms',q,b.slice(0,420))}})()"
}
main </dev/null
