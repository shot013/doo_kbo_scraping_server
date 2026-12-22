#!/usr/bin/env bash
# One-off read-only: 기록 질문 503이 몇 개 설치에서 났는지와 지금 터널 상태 (질문 글, 설치 id는 출력하지 않음)
q() { docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F " | "' <<<"$1"; }
main() {
  cd ~/doo_kbo_scraping_server
  echo "--- now $(TZ=Asia/Seoul date '+%F %T')"
  echo "[installs: label, first, last, total, errors]"
  q "WITH l AS (SELECT install_id, 'I'||row_number() OVER (ORDER BY min(created_at)) AS label, min(created_at) f, max(created_at) t, count(*) n, count(*) FILTER (WHERE status='ERROR') e FROM ask_record_questions GROUP BY install_id) SELECT label, to_char(f,'MM-DD HH24:MI'), to_char(t,'MM-DD HH24:MI'), n, e FROM l ORDER BY f;"
  echo "[errors by install]"
  q "WITH l AS (SELECT install_id, 'I'||row_number() OVER (ORDER BY min(created_at)) AS label FROM ask_record_questions GROUP BY install_id) SELECT to_char(q.created_at,'MM-DD HH24:MI:SS'), l.label FROM ask_record_questions q JOIN l USING (install_id) WHERE q.status='ERROR' ORDER BY q.created_at;"
  echo "[error installs in app events]"
  q "WITH l AS (SELECT install_id, 'I'||row_number() OVER (ORDER BY min(created_at)) AS label FROM ask_record_questions GROUP BY install_id) SELECT l.label, e.app_version, e.platform, e.os_version, count(*), to_char(min(e.occurred_at),'MM-DD HH24:MI'), to_char(max(e.occurred_at),'MM-DD HH24:MI') FROM l JOIN app_events e USING (install_id) WHERE l.install_id IN (SELECT install_id FROM ask_record_questions WHERE status='ERROR') GROUP BY 1,2,3,4 ORDER BY 1,6;"
  echo "[tunnel]"; ss -ltn 2>/dev/null | grep 11434 || echo "11434 not listening"
  docker compose -f docker-compose.prod.yml exec -T app node -e "const t=Date.now();fetch('http://host.docker.internal:11434/api/ps',{signal:AbortSignal.timeout(8000)}).then(r=>r.json()).then(j=>console.log('loaded',j.models.map(m=>m.name).join(','),Date.now()-t,'ms')).catch(e=>console.log('mac unreachable',e.name,e.cause&&e.cause.code))"
  echo "[sshd: model tunnel key sessions]"
  last -n 15 -F 2>/dev/null | awk '{print $1,$2,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14}' | head -15
  sudo -n journalctl -u ssh --since "2026-12-22 04:30" --no-pager 2>/dev/null | grep -iE "disconnect|closed|timeout|error|remote forward|bind" | sed -E 's/([0-9]{1,3}\.){3}[0-9]{1,3}/<ip>/g; s/SHA256:[^ ]+/<key>/g' | tail -40
  echo "[now questions]"; q "SELECT to_char(created_at,'MM-DD HH24:MI:SS'), status, latency_ms FROM ask_record_questions ORDER BY created_at DESC LIMIT 3;"
}
main </dev/null
