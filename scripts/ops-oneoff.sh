#!/usr/bin/env bash
# One-off read-only (KAN-165): 앱 QA 동안 들어온 기록 질문의 질문 글, 결과, 모델 SQL을 본다(QA 질문, 설치 id 제외). 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F " | " -c "$1"' _ "SELECT to_char(created_at at time zone 'Asia/Seoul','HH24:MI'), status, row_count, question, regexp_replace(coalesce(sql,''),'\s+',' ','g') FROM ask_record_questions WHERE created_at > now() - interval '2 hours' ORDER BY created_at" 2>&1 | cut -c1-420
}
main </dev/null
