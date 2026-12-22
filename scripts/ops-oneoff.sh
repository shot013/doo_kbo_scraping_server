#!/usr/bin/env bash
# One-off read-only (KAN-167): /ask-record 503 시각과 원인 (질문 글, 설치 id는 출력하지 않음)
q() { docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F " | "' <<<"$1"; }
main() {
  cd ~/doo_kbo_scraping_server
  echo "--- now $(TZ=Asia/Seoul date '+%F %T')"
  echo "[error logs since 12-20]"
  q "SELECT to_char(occurred_at,'MM-DD HH24:MI:SS'), method, route, status_code, left(regexp_replace(coalesce(message,''),'''[^'']*''','''?''','g'),160) FROM server_error_logs WHERE route LIKE '%ask-record%' AND occurred_at > now()-interval '3 days' ORDER BY occurred_at;"
  echo "[questions since 12-21 by status/model]"
  q "SELECT to_char(created_at,'MM-DD HH24'), status, model, count(*), max(latency_ms) FROM ask_record_questions WHERE created_at > now()-interval '30 hours' GROUP BY 1,2,3 ORDER BY 1;"
  echo "[not answered]"
  q "SELECT to_char(created_at,'MM-DD HH24:MI:SS'), status, model, attempts, latency_ms, left(regexp_replace(coalesce(error,''),'''[^'']*''','''?''','g'),160) FROM ask_record_questions WHERE status IN ('ERROR','PENDING') AND created_at > now()-interval '3 days' ORDER BY created_at;"
  echo "[container]"; docker inspect -f '{{.State.StartedAt}}' "$(docker compose -f docker-compose.prod.yml ps -q app)"
  docker compose -f docker-compose.prod.yml exec -T app node -e "const t=Date.now();fetch('http://host.docker.internal:11434/api/ps',{signal:AbortSignal.timeout(8000)}).then(r=>r.json()).then(j=>console.log('loaded',j.models.map(m=>m.name).join(','),Date.now()-t,'ms')).catch(e=>console.log('mac unreachable',e.name,e.cause&&e.cause.code))"
  echo "[warmer log]"; docker compose -f docker-compose.prod.yml logs --since 5h -t app 2>&1 | grep -i "warm\|LocalModel" | tail -25 | cut -c1-220
}
main </dev/null
