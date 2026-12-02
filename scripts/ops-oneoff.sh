#!/usr/bin/env bash
# Read-only: PGOPTIONS로 pg_stat_statements.track=none을 주면 점검 쿼리가 통계에 안 남는지 확인.
main() {
cd ~/doo_kbo_scraping_server
docker compose -f docker-compose.prod.yml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -At -c "SELECT rolsuper FROM pg_roles WHERE rolname = current_user" -c "SHOW pg_stat_statements.track"'
docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -At -c "SHOW pg_stat_statements.track" -c "SELECT 4242 AS ops_probe_hidden FROM game_line_scores LIMIT 1"'
docker compose -f docker-compose.prod.yml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -At -c "SELECT 4343 AS ops_probe_visible FROM game_line_scores LIMIT 1"'
docker compose -f docker-compose.prod.yml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -At -c "SELECT calls, left(query,60) FROM pg_stat_statements WHERE query LIKE '"'"'%ops_probe%'"'"'"'
}
main </dev/null
