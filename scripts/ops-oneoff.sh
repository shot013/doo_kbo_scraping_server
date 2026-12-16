#!/usr/bin/env bash
# One-off read-only (KAN-163): 2026 시즌 기록 느린 수집(요청마다 2분) 진행 확인. 바꾸는 것 없음. (17:05Z)
main() {
  cd ~/doo_kbo_scraping_server
  echo "now: $(date -u +%FT%TZ)"
  if pgrep -f 'scrape/season-stats' >/dev/null; then echo "collection: running"; else echo "collection: finished"; fi
  echo "--- result file"; cat ~/season_stats_2026_slow.json 2>/dev/null | tail -c 600; echo
  echo "--- app log (season, 4h)"
  docker compose -f docker-compose.prod.yml logs --since 4h --no-color app | grep -iE 'season|KBO record' | tail -15
  echo "--- rows"
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) AS batting, count(walks) AS walks_filled, count(ops) AS ops_filled, max(updated_at) AS last_update FROM season_batting_stats WHERE season_year=2026" -c "SELECT count(*) AS pitching, max(updated_at) AS last_update FROM season_pitching_stats WHERE season_year=2026"'
}
main </dev/null
