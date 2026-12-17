#!/usr/bin/env bash
# One-off read-only (KAN-165): 기록 질문 503 원인 조사. app 로그의 ask-record 줄, 최근 질문 기록(질문 글 제외), 맥 모델 목록 확인. POST·쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml ps app --format '{{.Status}}'
  echo "--- app log ask-record"
  docker compose -f docker-compose.prod.yml logs --since 40m app 2>&1 | grep -iE "ask-record|AskRecord|ollama|503|local" | tail -30 | cut -c1-300
  echo "--- recent questions"
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F " | " -c "$1"' _ "SELECT created_at, status, model, attempts, row_count, left(coalesce(error,''),200) FROM ask_record_questions ORDER BY created_at DESC LIMIT 15" 2>&1 | cut -c1-300
  echo "--- tags"
  docker compose -f docker-compose.prod.yml exec -T app node -e 'const t=Date.now();fetch(process.env.LOCAL_SQL_MODEL_URL+"/api/tags").then(r=>r.json()).then(j=>console.log("tags",Date.now()-t,"ms",j.models.map(m=>m.name).join(","))).catch(e=>console.log("tags error",e.message))'
}
main </dev/null
