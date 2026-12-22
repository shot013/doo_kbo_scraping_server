#!/usr/bin/env bash
# One-off read-only (KAN-167): /ask-record 503 이력과 맥 터널 상태 (질문 글, 설치 id는 출력하지 않음)
q() { docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F " | "' <<<"$1"; }
main() {
  cd ~/doo_kbo_scraping_server
  echo "--- now $(TZ=Asia/Seoul date '+%F %T')"
  echo "[error logs: 503 or ask-record, 10 days]"
  q "SELECT to_char(occurred_at,'MM-DD HH24:MI:SS'), method, route, status_code, via FROM server_error_logs WHERE (status_code=503 OR path LIKE '%ask-record%') AND occurred_at > now()-interval '10 days' ORDER BY occurred_at;"
  echo "[error log newest]"; q "SELECT to_char(max(occurred_at),'MM-DD HH24:MI:SS'), count(*) FROM server_error_logs;"
  echo "[metrics ask-record 4xx/5xx, 10 days]"
  q "SELECT to_char(bucket_start,'MM-DD HH24:MI'), method, route, status_code, via, request_count, max_duration_ms FROM request_metrics WHERE route LIKE '%ask-record%' AND status_code>=400 AND bucket_start > now()-interval '10 days' ORDER BY 1;"
  echo "[metrics ask-record POST, 30h]"
  q "SELECT to_char(bucket_start,'MM-DD HH24:MI'), status_code, via, request_count, max_duration_ms FROM request_metrics WHERE method='POST' AND route LIKE '%ask-record%' AND bucket_start > now()-interval '30 hours' ORDER BY 1;"
  echo "[questions by status, 10 days]"
  q "SELECT to_char(created_at,'MM-DD HH24:MI:SS'), status, model, attempts, latency_ms, regexp_replace(left(coalesce(error,''),160), \$r\$'[^']*'\$r\$, '?', 'g') FROM ask_record_questions WHERE status NOT IN ('ANSWERED','OUT_OF_SCOPE','NO_RECORD') AND created_at > now()-interval '10 days' ORDER BY created_at;"
  echo "[newest questions]"; q "SELECT to_char(created_at,'MM-DD HH24:MI:SS'), status FROM ask_record_questions ORDER BY created_at DESC LIMIT 3;"
  echo "[tunnel]"; ss -ltn 2>/dev/null | grep 11434 || echo "11434 not listening"
  docker compose -f docker-compose.prod.yml exec -T app node -e "const t=Date.now();fetch('http://host.docker.internal:11434/api/ps',{signal:AbortSignal.timeout(8000)}).then(r=>r.json()).then(j=>console.log('loaded',j.models.map(m=>m.name).join(','),Date.now()-t,'ms')).catch(e=>console.log('mac unreachable',e.name,e.cause&&e.cause.code))"
  docker compose -f docker-compose.prod.yml logs --since 5h -t app 2>&1 | grep "LocalModelWarmer" | cut -c1-200
}
main </dev/null
