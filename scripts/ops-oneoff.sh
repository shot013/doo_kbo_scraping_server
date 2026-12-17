#!/usr/bin/env bash
# One-off read-only (KAN-165): 2026 standings의 rank·승률·승차와 한국시리즈 경기 수 확인. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  q() { docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F " | " -c "$1"' _ "$1"; }
  q "SELECT rank, team_name, games_played, wins, losses, draws, win_rate, games_behind FROM standings WHERE season_year = 2026 ORDER BY win_rate DESC"
  q "SELECT series, count(*) FROM games WHERE season_year = 2026 AND status = 'FINISHED' GROUP BY series"
}
main </dev/null
