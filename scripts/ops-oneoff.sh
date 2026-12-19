#!/usr/bin/env bash
# One-off read-only (KAN-176): 표본 선수의 월별 합산(game_stats)을 다 더한 값이 KBO 공식 시즌 누적(season_*_stats)과 같은지 확인. 쓰기 없음, 외부 요청 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  cat > /tmp/kan176.sql <<'SQL'
\pset pager off
WITH g AS (
  SELECT gs.player_id, gs.player_name, gs.team_code, gs.stat_type, gs.game_id, gs.at_bats, gs.hits, gs.earned_runs,
         (FLOOR(gs.innings_pitched) * 3 + ROUND((gs.innings_pitched - FLOOR(gs.innings_pitched)) * 10)) AS outs
  FROM game_stats gs INNER JOIN games gm ON gm.id = gs.game_id
  WHERE gm.season_year = 2026 AND gm.status = 'FINISHED' AND gm.series = 'REGULAR'
), bat AS (
  SELECT player_id, MIN(player_name) AS name, string_agg(DISTINCT team_code, ',') AS teams, COUNT(DISTINCT game_id) AS games, SUM(at_bats) AS ab, SUM(hits) AS h
  FROM g WHERE stat_type = 'BATTING' AND player_id IN (54529, 66606, 54944, 62700, 77532) GROUP BY player_id
)
SELECT b.player_id, b.name, b.teams, b.games, b.ab, b.h, ROUND(b.h::numeric / NULLIF(b.ab, 0), 3) AS avg_sum,
       (SELECT string_agg(s.team_code || ':' || s.games || 'G ' || s.at_bats || 'AB ' || s.hits || 'H ' || COALESCE(s.batting_average::text, '-'), ' / ') FROM season_batting_stats s WHERE s.season_year = 2026 AND s.player_name = b.name AND position(s.team_code IN b.teams) > 0) AS kbo
FROM bat b ORDER BY 1;
WITH g AS (
  SELECT gs.player_id, gs.player_name, gs.team_code, gs.stat_type, gs.game_id, gs.earned_runs,
         (FLOOR(gs.innings_pitched) * 3 + ROUND((gs.innings_pitched - FLOOR(gs.innings_pitched)) * 10)) AS outs
  FROM game_stats gs INNER JOIN games gm ON gm.id = gs.game_id
  WHERE gm.season_year = 2026 AND gm.status = 'FINISHED' AND gm.series = 'REGULAR'
), pit AS (
  SELECT player_id, MIN(player_name) AS name, string_agg(DISTINCT team_code, ',') AS teams, COUNT(DISTINCT game_id) AS games, SUM(outs) AS outs, SUM(earned_runs) AS er
  FROM g WHERE stat_type = 'PITCHING' AND player_id IN (54640, 54768) GROUP BY player_id
)
SELECT p.player_id, p.name, p.teams, p.games, (p.outs / 3)::int || '.' || (p.outs % 3)::int AS ip, p.er, ROUND(p.er * 27.0 / NULLIF(p.outs, 0), 2) AS era_sum,
       (SELECT string_agg(s.team_code || ':' || s.games || 'G ' || s.innings_pitched || 'IP ' || s.earned_runs || 'ER ' || COALESCE(s.era::text, '-'), ' / ') FROM season_pitching_stats s WHERE s.season_year = 2026 AND s.player_name = p.name AND position(s.team_code IN p.teams) > 0) AS kbo
FROM pit p ORDER BY 1;
SQL
  docker compose -f docker-compose.prod.yml cp /tmp/kan176.sql postgres:/tmp/kan176.sql
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/kan176.sql'
  docker compose -f docker-compose.prod.yml exec -T postgres rm -f /tmp/kan176.sql
  rm -f /tmp/kan176.sql
}
main </dev/null
