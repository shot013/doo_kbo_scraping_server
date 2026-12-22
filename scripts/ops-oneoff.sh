#!/usr/bin/env bash
# One-off read-only (KAN-167): 교체 확인용 시험 질문 1개의 SQL 보기(직접 만든 질문)
main() {
  cd ~/doo_kbo_scraping_server
  echo "--- sql"
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "SELECT model, status, sql FROM ask_record_questions WHERE install_id = '"'"'00000000-0000-4000-8000-000000000167'"'"' ORDER BY 1"'
}
main </dev/null
