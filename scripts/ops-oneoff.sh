#!/usr/bin/env bash
# One-off read-only (KAN-165): 배포 뒤 느린 답 확인. 최근 질문 응답 시간(질문 글 없음), warmer·실패 로그, Ollama 상태. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  q() { docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F " | " -c "$1"' _ "$1"; }
  q "SELECT to_char(created_at AT TIME ZONE 'Asia/Seoul','MM-DD HH24:MI:SS'), status, model, attempts, latency_ms, cached, row_count, left(error, 100) FROM ask_record_questions WHERE created_at > now() - interval '3 hours' ORDER BY created_at"
  docker compose -f docker-compose.prod.yml logs --no-color --since 3h app 2>&1 | grep -E "LocalModelWarmer|ask-record .* failed|answer writer" | sed 's/\x1b\[[0-9;]*m//g' | tail -20
  docker compose -f docker-compose.prod.yml exec -T app node -e '
    fetch("http://host.docker.internal:11434/api/ps",{signal:AbortSignal.timeout(5000)}).then(r=>r.json()).then(j=>console.log("ps",JSON.stringify((j.models||[]).map(m=>({n:m.name,ctx:m.context_length,vram:m.size_vram,size:m.size,exp:m.expires_at})))))
      .catch(e=>console.log("ps fail",String(e.cause||e)));'
}
main </dev/null
