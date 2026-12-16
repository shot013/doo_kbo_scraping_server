#!/usr/bin/env bash
# One-off read-only (KAN-165): data-only dump of the 5 ask-record tables (public KBO stats) for the local evaluation DB.
main() {
  cd ~/doo_kbo_scraping_server
  echo 'DUMP_BEGIN'
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --data-only -t standings -t season_batting_stats -t season_pitching_stats -t games -t players' | gzip -9 | base64 -w 200
  echo 'DUMP_END'
}
main </dev/null
