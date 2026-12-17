#!/usr/bin/env bash
# One-off read-only (KAN-165): 앱 QA 중 기록 질문 결과 상태만 본다(질문 글 제외). 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F " | " -c "$1"' _ "SELECT created_at, status, model, attempts, row_count, left(coalesce(error,''),120) FROM ask_record_questions ORDER BY created_at DESC LIMIT 20" 2>&1 | cut -c1-260
}
main </dev/null
