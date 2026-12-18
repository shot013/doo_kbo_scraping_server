#!/usr/bin/env bash
# One-off read-only (KAN-165): 배포 뒤 실패 SQL 확인(문자열 값은 ?로 가림, 질문 글 없음). 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  q() { docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F " | " -c "$1"' _ "$1"; }
  q "SELECT to_char(created_at AT TIME ZONE 'Asia/Seoul','MM-DD HH24:MI:SS'), regexp_replace(sql, \$r\$'[^']*'\$r\$, '?', 'g') FROM ask_record_questions WHERE created_at > now() - interval '80 minutes' AND status = 'ERROR' ORDER BY created_at"
  q "SELECT table_name, string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_name IN ('season_batting_stats','season_pitching_stats','players') GROUP BY table_name"
}
main </dev/null
