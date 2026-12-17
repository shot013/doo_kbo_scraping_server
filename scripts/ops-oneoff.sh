#!/usr/bin/env bash
# One-off read-only (KAN-165): 7B 연결 확인. app 컨테이너에 모델 설정이 들어갔는지(값은 출력 안 함), 컨테이너에서 맥 모델 목록이 보이는지, 추천 질문 API가 되는지만 본다. POST·쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml ps app --format '{{.Status}}'
  docker compose -f docker-compose.prod.yml exec -T app sh -c 'for k in LOCAL_SQL_MODEL_URL LOCAL_SQL_MODEL_NAME ASK_RECORD_DB_PASSWORD ANTHROPIC_API_KEY; do eval v=\$$k; [ -n "$v" ] && echo "$k: 있음" || echo "$k: 없음"; done; echo "model name: $LOCAL_SQL_MODEL_NAME"'
  docker compose -f docker-compose.prod.yml exec -T app node -e 'const t=Date.now();fetch(process.env.LOCAL_SQL_MODEL_URL+"/api/tags").then(r=>r.json()).then(j=>console.log("tags",Date.now()-t,"ms",j.models.map(m=>m.name).join(","))).catch(e=>console.log("tags error",e.message))'
  curl -s -o /dev/null -w "GET /ask-record/suggestions -> %{http_code}\n" http://localhost:3651/ask-record/suggestions
  curl -s http://localhost:3651/ask-record/suggestions | head -c 300; echo
}
main </dev/null
