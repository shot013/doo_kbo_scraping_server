main() {
  cd ~/doo_kbo_scraping_server
  echo "== kbo-player-movements recent runs (KST)"
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT (scraped_at AT TIME ZONE '"'"'Asia/Seoul'"'"') AS kst, status, items_scraped, duration_ms, left(coalesce(error_message, '"'"''"'"'), 80) AS err FROM scrape_source_health WHERE source_name = '"'"'kbo-player-movements'"'"' ORDER BY scraped_at DESC LIMIT 6"'
  echo "== player-movements scheduler logs since 12h"
  docker compose -f docker-compose.prod.yml logs --since 12h --no-color app | grep -i 'player-movements\|player transaction' | tail -10
}
main </dev/null
