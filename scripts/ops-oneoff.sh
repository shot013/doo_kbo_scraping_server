#!/usr/bin/env bash
# One-off read-only (KAN-163): check after deploy e795f1d. SELECT only.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT name FROM migrations ORDER BY id DESC LIMIT 2" -c "SELECT count(*) AS rows, count(walks) AS walks_filled, count(ops) AS ops_filled, count(stolen_bases) AS sb_filled, max(updated_at) AS last_update FROM season_batting_stats WHERE season_year = 2026"'
  docker compose -f docker-compose.prod.yml logs --since 15m app 2>&1 | grep -iE "error|exception" | tail -5
  echo "error-lines-done"
}
main </dev/null
