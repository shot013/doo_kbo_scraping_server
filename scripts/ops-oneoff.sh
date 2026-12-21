#!/usr/bin/env bash
# One-off read-only (KAN-167 배포 확인, 2026-12-22 KST): ask_record 뷰, 읽기 전용 역할 설정, 소속이 바뀐 선수(공개 정보). 질문 글·설치 id 출력 없음. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  cat > /tmp/kan167_check.sql <<'SQL'
\pset pager off
SELECT rolname, rolconfig FROM pg_roles WHERE rolname = 'ask_record_reader';
SELECT has_table_privilege('ask_record_reader', 'ask_record.players', 'SELECT') v_players, has_table_privilege('ask_record_reader', 'ask_record.player_moves', 'SELECT') v_moves, has_table_privilege('ask_record_reader', 'public.player_transactions', 'SELECT') raw_tx;
SET search_path = ask_record, public;
SELECT p.name, r.team_code roster, p.team_code now FROM players p JOIN public.players r USING (id) WHERE p.team_code <> r.team_code ORDER BY 1;
SELECT count(*) moves, count(*) FILTER (WHERE to_team_code IS NOT NULL) transfers FROM player_moves;
EXPLAIN ANALYZE SELECT name, team_name, height_cm FROM players ORDER BY height_cm DESC NULLS LAST LIMIT 10;
SQL
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < /tmp/kan167_check.sql
  rm -f /tmp/kan167_check.sql
}
main </dev/null
