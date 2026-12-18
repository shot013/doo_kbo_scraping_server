#!/usr/bin/env bash
# One-off read-only (KAN-165): 기록 질문 503 원인 확인. 터널 포트, 컨테이너에서 Ollama 응답, 최근 질문 상태, 모델 로그. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  echo "== host listener 11434"; ss -ltn | grep 11434 || echo "없음"
  echo "== container -> ollama"
  docker compose -f docker-compose.prod.yml exec -T app node -e '
    const t=Date.now();
    fetch("http://host.docker.internal:11434/api/tags",{signal:AbortSignal.timeout(5000)})
      .then(r=>r.json().then(j=>console.log("tags",r.status,Date.now()-t+"ms",(j.models||[]).map(m=>m.name).join(","))))
      .catch(e=>console.log("tags fail",Date.now()-t+"ms",String(e.cause||e)));
    fetch("http://host.docker.internal:11434/api/ps",{signal:AbortSignal.timeout(5000)})
      .then(r=>r.json().then(j=>console.log("ps",(j.models||[]).map(m=>m.name+" until "+m.expires_at).join(","))))
      .catch(e=>console.log("ps fail",String(e.cause||e)));'
  echo "== env"; docker compose -f docker-compose.prod.yml exec -T app sh -c 'for k in LOCAL_SQL_MODEL_URL LOCAL_SQL_MODEL_NAME; do eval v=\$$k; [ -n "$v" ] && echo "$k 있음" || echo "$k 없음"; done'
  q() { docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F " | " -c "$1"' _ "$1"; }
  echo "== recent questions (no question text)"
  q "SELECT created_at AT TIME ZONE 'Asia/Seoul', status, model, attempts, latency_ms, left(error, 120) FROM ask_record_questions ORDER BY created_at DESC LIMIT 15"
  echo "== app logs (model/ask-record, 14h)"
  docker compose -f docker-compose.prod.yml logs --no-color --since 14h app 2>&1 | grep -E "local sql model|ask-record .* failed" | tail -30
}
main </dev/null
