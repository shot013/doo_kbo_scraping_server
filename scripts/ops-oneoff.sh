#!/usr/bin/env bash
# One-off read-only (KAN-167, 2026-12-22 KST): 기록 질문에 붙일 선수 이동 공시 표(KBO 공개 공시) 덤프와 연도·종류별 개수. 질문 글·설치 id 출력 없음. 쓰기 없음, 외부 요청 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT extract(year FROM announced_on) y, count(*), min(announced_on), max(announced_on) FROM player_transactions GROUP BY 1 ORDER BY 1" -c "SELECT category_code, category_name, count(*) FROM player_transactions GROUP BY 1,2 ORDER BY 1" -c "SELECT current_setting(\$\$search_path\$\$)" -c "SELECT rolname, rolconfig FROM pg_roles WHERE rolname = \$\$ask_record_reader\$\$"'
  echo "=====DUMP-BEGIN====="
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges -t player_transactions' | gzip -9 | base64 -w 2000
  echo "=====DUMP-END====="
}
main </dev/null
