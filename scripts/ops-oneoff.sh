#!/usr/bin/env bash
# One-off read-only (KAN-176): 월별 타율·평균자책 합산 쿼리를 운영 DB에서 시험하고, 표본 선수의 KBO 기록실 상황별(월별) 기록과 대조. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  psqlq() {
    docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" $1"
  }
  cat > /tmp/kan176.sql <<'SQL'
\pset pager off
WITH reg AS (SELECT gs.*, g.game_date FROM game_stats gs INNER JOIN games g ON g.id = gs.game_id WHERE g.season_year = 2026 AND g.status = 'FINISHED' AND g.series = 'REGULAR'),
samples AS (
  (SELECT 'bat_top' AS kind, player_id, stat_type FROM reg WHERE stat_type='BATTING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY SUM(at_bats) DESC LIMIT 2)
  UNION ALL
  (SELECT 'pit_starter', player_id, stat_type FROM reg WHERE stat_type='PITCHING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY SUM(FLOOR(innings_pitched)*3 + ROUND((innings_pitched-FLOOR(innings_pitched))*10)) DESC LIMIT 1)
  UNION ALL
  (SELECT 'pit_reliever', player_id, stat_type FROM reg WHERE stat_type='PITCHING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY COUNT(DISTINCT game_id) DESC LIMIT 1)
  UNION ALL
  (SELECT 'moved', player_id, stat_type FROM reg WHERE player_id IS NOT NULL GROUP BY player_id, stat_type HAVING COUNT(DISTINCT team_code) > 1 ORDER BY COUNT(DISTINCT game_id) DESC LIMIT 3))
SELECT s.kind, s.player_id, s.stat_type, string_agg(DISTINCT r.team_code, ',') AS teams, MIN(r.player_name) AS name FROM samples s JOIN reg r ON r.player_id = s.player_id AND r.stat_type = s.stat_type GROUP BY 1,2,3 ORDER BY 1;
-- 서버 코드와 같은 모양의 월별 합산 (BATTING)
WITH reg AS (SELECT gs.*, g.game_date FROM game_stats gs INNER JOIN games g ON g.id = gs.game_id WHERE g.season_year = 2026 AND g.status = 'FINISHED' AND g.series = 'REGULAR'),
samples AS (
  (SELECT 'bat_top' AS kind, player_id, stat_type FROM reg WHERE stat_type='BATTING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY SUM(at_bats) DESC LIMIT 2)
  UNION ALL
  (SELECT 'pit_starter', player_id, stat_type FROM reg WHERE stat_type='PITCHING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY SUM(FLOOR(innings_pitched)*3 + ROUND((innings_pitched-FLOOR(innings_pitched))*10)) DESC LIMIT 1)
  UNION ALL
  (SELECT 'pit_reliever', player_id, stat_type FROM reg WHERE stat_type='PITCHING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY COUNT(DISTINCT game_id) DESC LIMIT 1)
  UNION ALL
  (SELECT 'moved', player_id, stat_type FROM reg WHERE player_id IS NOT NULL GROUP BY player_id, stat_type HAVING COUNT(DISTINCT team_code) > 1 ORDER BY COUNT(DISTINCT game_id) DESC LIMIT 3))
SELECT gs.player_id, EXTRACT(MONTH FROM g.game_date)::int AS month, COUNT(DISTINCT gs.game_id)::int AS games, SUM(gs.at_bats)::int AS "atBats", SUM(gs.hits)::int AS hits
  FROM game_stats gs INNER JOIN games g ON g.id = gs.game_id
  WHERE gs.stat_type = 'BATTING' AND gs.player_id IN (SELECT player_id FROM samples WHERE stat_type='BATTING') AND g.season_year = 2026 AND g.status = 'FINISHED' AND g.series = 'REGULAR'
  GROUP BY 1, 2 ORDER BY 1, 2;
-- (PITCHING)
WITH reg AS (SELECT gs.*, g.game_date FROM game_stats gs INNER JOIN games g ON g.id = gs.game_id WHERE g.season_year = 2026 AND g.status = 'FINISHED' AND g.series = 'REGULAR'),
samples AS (
  (SELECT 'bat_top' AS kind, player_id, stat_type FROM reg WHERE stat_type='BATTING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY SUM(at_bats) DESC LIMIT 2)
  UNION ALL
  (SELECT 'pit_starter', player_id, stat_type FROM reg WHERE stat_type='PITCHING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY SUM(FLOOR(innings_pitched)*3 + ROUND((innings_pitched-FLOOR(innings_pitched))*10)) DESC LIMIT 1)
  UNION ALL
  (SELECT 'pit_reliever', player_id, stat_type FROM reg WHERE stat_type='PITCHING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY COUNT(DISTINCT game_id) DESC LIMIT 1)
  UNION ALL
  (SELECT 'moved', player_id, stat_type FROM reg WHERE player_id IS NOT NULL GROUP BY player_id, stat_type HAVING COUNT(DISTINCT team_code) > 1 ORDER BY COUNT(DISTINCT game_id) DESC LIMIT 3))
SELECT gs.player_id, EXTRACT(MONTH FROM g.game_date)::int AS month, COUNT(DISTINCT gs.game_id)::int AS games, SUM((FLOOR(gs.innings_pitched) * 3 + ROUND((gs.innings_pitched - FLOOR(gs.innings_pitched)) * 10)))::int AS outs, SUM(gs.earned_runs)::int AS "earnedRuns"
  FROM game_stats gs INNER JOIN games g ON g.id = gs.game_id
  WHERE gs.stat_type = 'PITCHING' AND gs.player_id IN (SELECT player_id FROM samples WHERE stat_type='PITCHING') AND g.season_year = 2026 AND g.status = 'FINISHED' AND g.series = 'REGULAR'
  GROUP BY 1, 2 ORDER BY 1, 2;
-- 정규시즌 경기의 달별 수, player_id 비어 있는 비율
SELECT EXTRACT(MONTH FROM game_date)::int AS month, COUNT(*) FROM games WHERE season_year = 2026 AND series = 'REGULAR' AND status = 'FINISHED' GROUP BY 1 ORDER BY 1;
WITH reg AS (SELECT gs.*, g.game_date FROM game_stats gs INNER JOIN games g ON g.id = gs.game_id WHERE g.season_year = 2026 AND g.status = 'FINISHED' AND g.series = 'REGULAR'),
samples AS (
  (SELECT 'bat_top' AS kind, player_id, stat_type FROM reg WHERE stat_type='BATTING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY SUM(at_bats) DESC LIMIT 2)
  UNION ALL
  (SELECT 'pit_starter', player_id, stat_type FROM reg WHERE stat_type='PITCHING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY SUM(FLOOR(innings_pitched)*3 + ROUND((innings_pitched-FLOOR(innings_pitched))*10)) DESC LIMIT 1)
  UNION ALL
  (SELECT 'pit_reliever', player_id, stat_type FROM reg WHERE stat_type='PITCHING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY COUNT(DISTINCT game_id) DESC LIMIT 1)
  UNION ALL
  (SELECT 'moved', player_id, stat_type FROM reg WHERE player_id IS NOT NULL GROUP BY player_id, stat_type HAVING COUNT(DISTINCT team_code) > 1 ORDER BY COUNT(DISTINCT game_id) DESC LIMIT 3))
SELECT stat_type, COUNT(*) AS total, SUM(CASE WHEN player_id IS NULL THEN 1 ELSE 0 END) AS no_player_id FROM reg GROUP BY 1;
\copy (WITH reg AS (SELECT gs.*, g.game_date FROM game_stats gs INNER JOIN games g ON g.id = gs.game_id WHERE g.season_year = 2026 AND g.status = 'FINISHED' AND g.series = 'REGULAR'), samples AS (   (SELECT 'bat_top' AS kind, player_id, stat_type FROM reg WHERE stat_type='BATTING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY SUM(at_bats) DESC LIMIT 2)   UNION ALL   (SELECT 'pit_starter', player_id, stat_type FROM reg WHERE stat_type='PITCHING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY SUM(FLOOR(innings_pitched)*3 + ROUND((innings_pitched-FLOOR(innings_pitched))*10)) DESC LIMIT 1)   UNION ALL   (SELECT 'pit_reliever', player_id, stat_type FROM reg WHERE stat_type='PITCHING' AND player_id IS NOT NULL GROUP BY player_id, stat_type ORDER BY COUNT(DISTINCT game_id) DESC LIMIT 1)   UNION ALL   (SELECT 'moved', player_id, stat_type FROM reg WHERE player_id IS NOT NULL GROUP BY player_id, stat_type HAVING COUNT(DISTINCT team_code) > 1 ORDER BY COUNT(DISTINCT game_id) DESC LIMIT 3)) SELECT player_id || ' ' || stat_type FROM samples) TO '/tmp/kan176_ids.txt'
SQL
  docker compose -f docker-compose.prod.yml cp /tmp/kan176.sql postgres:/tmp/kan176.sql
  psqlq "-f /tmp/kan176.sql"
  docker compose -f docker-compose.prod.yml cp postgres:/tmp/kan176_ids.txt /tmp/kan176_ids.txt
  docker compose -f docker-compose.prod.yml exec -T postgres rm -f /tmp/kan176.sql /tmp/kan176_ids.txt
  echo '## KBO 기록실 상황별(월별) 대조, 요청 사이 3초'
  while read -r id type; do
    if [ "$type" = "BATTING" ]; then path=HitterDetail; else path=PitcherDetail; fi
    echo "### $id $type"
    curl -s -m 20 -A 'Mozilla/5.0' "https://www.koreabaseball.com/Record/Player/$path/Situation.aspx?playerId=$id" \
      | tr -d '\r' | sed 's/<[^>]*>/ /g' | tr -s ' \t' ' ' | grep -E '[0-9]+월|월별' | head -30
    sleep 3
  done < /tmp/kan176_ids.txt
  rm -f /tmp/kan176_ids.txt /tmp/kan176.sql
}
main </dev/null
