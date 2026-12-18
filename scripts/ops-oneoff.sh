#!/usr/bin/env bash
# One-off read-only (KAN-174): 운영 DB·API에 2027 정규시즌 일정이 들어왔는지, 앱 2.6.0이 부를 조회가 어떤 값을 주는지 확인. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT season_year, series, to_char(game_date, '"'"'YYYY-MM'"'"') AS month, count(*), min(game_date), max(game_date), sum(CASE WHEN stadium IS NULL THEN 1 ELSE 0 END) AS no_stadium FROM games WHERE season_year >= 2027 GROUP BY 1,2,3 ORDER BY 1,2,3"'
  echo '## opener'
  curl -s -w '\n%{http_code}\n' 'http://localhost:3651/games?seasonYear=2027&series=REGULAR&sortBy=scheduledAt&limit=10' | head -c 4000
  echo '## LG first 5'
  curl -s -w '\n%{http_code}\n' 'http://localhost:3651/games?teamCode=LG&seasonYear=2027&series=REGULAR&sortBy=scheduledAt&sortOrder=ASC&limit=5' | head -c 3000
  echo '## scrape logs (schedule)'
  docker compose -f docker-compose.prod.yml logs --since 30h --no-color app | grep -i 'schedule\|next season\|2027' | tail -15
}
main </dev/null
