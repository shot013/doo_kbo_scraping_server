#!/usr/bin/env bash
# 읽기 전용: 선수 상대 기록(구단별/상대 투수·타자별) 정합성 점검 SELECT만 실행한다.
main() {
cd ~/doo_kbo_scraping_server || exit 1
q() {
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres \
    sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -P pager=off -v ON_ERROR_STOP=0 -X -q' 
}
q <<'SQL'
\echo === 1. coverage by season/series (finished games, with box score, with plate appearances)
SELECT g.season_year, g.series, COUNT(*) AS finished,
  COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM game_stats gs WHERE gs.game_id=g.id)) AS with_box,
  COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM plate_appearances pa WHERE pa.game_id=g.id)) AS with_pa,
  MIN(g.game_date) AS first_d, MAX(g.game_date) AS last_d
FROM games g WHERE g.status='FINISHED' GROUP BY 1,2 ORDER BY 1,2;
\echo === 1b. 2026 regular by month
SELECT to_char(g.game_date,'YYYY-MM') m, COUNT(*) fin,
  COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM game_stats gs WHERE gs.game_id=g.id)) box,
  COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM plate_appearances pa WHERE pa.game_id=g.id)) pa
FROM games g WHERE g.status='FINISHED' AND g.series='REGULAR' AND g.season_year=2026 GROUP BY 1 ORDER BY 1;
\echo === 1c. games status distribution 2026 regular
SELECT status, COUNT(*) FROM games WHERE season_year=2026 AND series='REGULAR' GROUP BY 1;
\echo === 1d. per-team finished regular games 2026 (expect 144)
SELECT t, COUNT(*) FROM (SELECT home_team_code t FROM games WHERE season_year=2026 AND series='REGULAR' AND status='FINISHED' UNION ALL SELECT away_team_code FROM games WHERE season_year=2026 AND series='REGULAR' AND status='FINISHED') x GROUP BY 1 ORDER BY 1;
\echo === 2. duplicate box rows (same game, player, type)
SELECT COUNT(*) dup_groups FROM (SELECT game_id, player_id, stat_type FROM game_stats WHERE player_id IS NOT NULL GROUP BY 1,2,3 HAVING COUNT(*)>1) d;
SELECT COUNT(*) FILTER (WHERE player_id IS NULL) null_pid, COUNT(*) total FROM game_stats;
\echo === 2b. plate appearances null ids, 2026 regular
SELECT COUNT(*) total, COUNT(*) FILTER (WHERE batter_id IS NULL) null_batter, COUNT(*) FILTER (WHERE pitcher_id IS NULL) null_pitcher,
  COUNT(*) FILTER (WHERE result='OTHER_OUT' AND NOT is_at_bat) unclassified
FROM plate_appearances pa JOIN games g ON g.id=pa.game_id WHERE g.series='REGULAR' AND pa.season_year=2026;
\echo === 3. unclassified result texts (OTHER_OUT, not at-bat) top 40
SELECT result_text, COUNT(*) FROM plate_appearances WHERE result='OTHER_OUT' AND NOT is_at_bat GROUP BY 1 ORDER BY 2 DESC LIMIT 40;
\echo === 3b. texts with 안타 not classified HIT
SELECT result_text, result, is_at_bat, COUNT(*) FROM plate_appearances WHERE result_text LIKE '%안타%' AND result<>'HIT' GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 20;
\echo === 3c. at-bat OTHER_OUT texts containing 출루 or 방해 or 낫아웃 top 25
SELECT result_text, result, is_at_bat, COUNT(*) FROM plate_appearances WHERE (result_text LIKE '%출루%' OR result_text LIKE '%방해%' OR result_text LIKE '%낫%') GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 25;
\echo === 4. per-game batter cross check: PA-derived AB/H vs box AB/H (2026 regular, games having PA)
WITH pa AS (
  SELECT pa.game_id, pa.batter_id, COUNT(*) FILTER (WHERE is_at_bat) ab, COUNT(*) FILTER (WHERE result='HIT') h, COUNT(*) FILTER (WHERE result='STRIKEOUT') so
  FROM plate_appearances pa JOIN games g ON g.id=pa.game_id WHERE g.series='REGULAR' AND pa.season_year=2026 AND batter_id IS NOT NULL GROUP BY 1,2),
box AS (
  SELECT gs.game_id, gs.player_id, SUM(at_bats) ab, SUM(hits) h FROM game_stats gs JOIN games g ON g.id=gs.game_id
  WHERE gs.stat_type='BATTING' AND g.series='REGULAR' AND g.season_year=2026 AND gs.game_id IN (SELECT game_id FROM pa) GROUP BY 1,2)
SELECT COUNT(*) pairs,
  COUNT(*) FILTER (WHERE pa.ab IS NULL) box_only, COUNT(*) FILTER (WHERE box.ab IS NULL) pa_only,
  COUNT(*) FILTER (WHERE pa.ab=box.ab AND pa.h=box.h) exact,
  COUNT(*) FILTER (WHERE pa.ab<>box.ab) ab_diff, COUNT(*) FILTER (WHERE pa.h<>box.h) h_diff,
  SUM(box.ab) box_ab, SUM(pa.ab) pa_ab, SUM(box.h) box_h, SUM(pa.h) pa_h
FROM pa FULL JOIN box ON box.game_id=pa.game_id AND box.player_id=pa.batter_id;
\echo === 4b. per-game pitcher cross check: PA-derived AB/H/SO vs box
WITH pa AS (
  SELECT pa.game_id, pa.pitcher_id, COUNT(*) FILTER (WHERE is_at_bat) ab, COUNT(*) FILTER (WHERE result='HIT') h, COUNT(*) FILTER (WHERE result='STRIKEOUT') so, COUNT(*) bf
  FROM plate_appearances pa JOIN games g ON g.id=pa.game_id WHERE g.series='REGULAR' AND pa.season_year=2026 AND pitcher_id IS NOT NULL GROUP BY 1,2),
box AS (
  SELECT gs.game_id, gs.player_id, SUM(at_bats_against) ab, SUM(hits_allowed) h, SUM(strikeouts_pitched) so, SUM(pitch_count) pc FROM game_stats gs JOIN games g ON g.id=gs.game_id
  WHERE gs.stat_type='PITCHING' AND g.series='REGULAR' AND g.season_year=2026 AND gs.game_id IN (SELECT game_id FROM pa) GROUP BY 1,2)
SELECT COUNT(*) pairs, COUNT(*) FILTER (WHERE pa.ab IS NULL) box_only, COUNT(*) FILTER (WHERE box.ab IS NULL) pa_only,
  COUNT(*) FILTER (WHERE pa.ab=box.ab AND pa.h=box.h AND pa.so=box.so) exact,
  COUNT(*) FILTER (WHERE pa.ab<>box.ab) ab_diff, COUNT(*) FILTER (WHERE pa.h<>box.h) h_diff, COUNT(*) FILTER (WHERE pa.so<>box.so) so_diff,
  SUM(box.ab) box_ab, SUM(pa.ab) pa_ab, SUM(box.h) box_h, SUM(pa.h) pa_h, SUM(box.so) box_so, SUM(pa.so) pa_so, SUM(pa.bf) pa_bf, SUM(box.pc) box_pitch_count_col
FROM pa FULL JOIN box ON box.game_id=pa.game_id AND box.player_id=pa.pitcher_id;
\echo === 4c. sample pitcher-level mismatches (20)
WITH pa AS (
  SELECT pa.game_id, pa.pitcher_id, MAX(pa.pitcher_name) nm, COUNT(*) FILTER (WHERE is_at_bat) ab, COUNT(*) FILTER (WHERE result='HIT') h, COUNT(*) FILTER (WHERE result='STRIKEOUT') so
  FROM plate_appearances pa JOIN games g ON g.id=pa.game_id WHERE g.series='REGULAR' AND pa.season_year=2026 AND pitcher_id IS NOT NULL GROUP BY 1,2),
box AS (
  SELECT gs.game_id, gs.player_id, MAX(player_name) nm, SUM(at_bats_against) ab, SUM(hits_allowed) h, SUM(strikeouts_pitched) so FROM game_stats gs
  WHERE gs.stat_type='PITCHING' AND gs.game_id IN (SELECT game_id FROM pa) GROUP BY 1,2)
SELECT COALESCE(pa.game_id,box.game_id) g, COALESCE(box.nm,pa.nm) nm, box.ab bab, pa.ab pab, box.h bh, pa.h ph, box.so bso, pa.so pso
FROM pa FULL JOIN box ON box.game_id=pa.game_id AND box.player_id=pa.pitcher_id
WHERE pa.ab IS DISTINCT FROM box.ab OR pa.h IS DISTINCT FROM box.h OR pa.so IS DISTINCT FROM box.so ORDER BY 1 LIMIT 20;
\echo === 4d. sample batter-level mismatches (20)
WITH pa AS (
  SELECT pa.game_id, pa.batter_id, MAX(batter_name) nm, COUNT(*) FILTER (WHERE is_at_bat) ab, COUNT(*) FILTER (WHERE result='HIT') h
  FROM plate_appearances pa JOIN games g ON g.id=pa.game_id WHERE g.series='REGULAR' AND pa.season_year=2026 AND batter_id IS NOT NULL GROUP BY 1,2),
box AS (
  SELECT gs.game_id, gs.player_id, MAX(player_name) nm, SUM(at_bats) ab, SUM(hits) h FROM game_stats gs
  WHERE gs.stat_type='BATTING' AND gs.game_id IN (SELECT game_id FROM pa) GROUP BY 1,2)
SELECT COALESCE(pa.game_id,box.game_id) g, COALESCE(box.nm,pa.nm) nm, box.ab bab, pa.ab pab, box.h bh, pa.h ph
FROM pa FULL JOIN box ON box.game_id=pa.game_id AND box.player_id=pa.batter_id
WHERE pa.ab IS DISTINCT FROM box.ab OR pa.h IS DISTINCT FROM box.h ORDER BY 1 LIMIT 20;
\echo === 5. box-score season sum vs KBO season stats (batters, 2026), top 25 by season AB
WITH b AS (SELECT gs.player_id, MAX(gs.player_name) nm, string_agg(DISTINCT gs.team_code, '/') teams, COUNT(DISTINCT gs.game_id) gms, SUM(at_bats) ab, SUM(hits) h
  FROM game_stats gs JOIN games g ON g.id=gs.game_id WHERE gs.stat_type='BATTING' AND g.season_year=2026 AND g.series='REGULAR' AND g.status='FINISHED' GROUP BY 1)
SELECT s.team_code, s.player_name, s.games s_g, b.gms b_g, s.at_bats s_ab, b.ab b_ab, s.hits s_h, b.h b_h, s.batting_average s_avg, b.teams, s.updated_at::date upd
FROM season_batting_stats s LEFT JOIN players p ON p.team_code=s.team_code AND p.name=s.player_name LEFT JOIN b ON b.player_id=p.id
WHERE s.season_year=2026 ORDER BY s.at_bats DESC LIMIT 25;
\echo === 5b. season stats rows count and summary
SELECT season_year, COUNT(*), MAX(at_bats), SUM(at_bats), MAX(updated_at) FROM season_batting_stats GROUP BY 1 ORDER BY 1;
SELECT season_year, COUNT(*), MAX(games), MAX(updated_at) FROM season_pitching_stats GROUP BY 1 ORDER BY 1;
\echo === 5c. pitchers: box sum vs season stats, top 20 by season K
WITH b AS (SELECT gs.player_id, COUNT(DISTINCT gs.game_id) gms, SUM(hits_allowed) h, SUM(strikeouts_pitched) so, SUM(at_bats_against) ab
  FROM game_stats gs JOIN games g ON g.id=gs.game_id WHERE gs.stat_type='PITCHING' AND g.season_year=2026 AND g.series='REGULAR' AND g.status='FINISHED' GROUP BY 1)
SELECT s.team_code, s.player_name, s.games s_g, b.gms b_g, s.hits_allowed s_h, b.h b_h, s.strikeouts_pitched s_so, b.so b_so, b.ab b_ab, s.updated_at::date
FROM season_pitching_stats s LEFT JOIN players p ON p.team_code=s.team_code AND p.name=s.player_name LEFT JOIN b ON b.player_id=p.id
WHERE s.season_year=2026 ORDER BY s.strikeouts_pitched DESC LIMIT 20;
\echo === 6. same-name players
SELECT name, COUNT(*), string_agg(team_code||':'||id||':'||position, ', ') FROM players GROUP BY 1 HAVING COUNT(*)>1 ORDER BY 2 DESC LIMIT 30;
\echo === 6b. players with box rows under 2+ teams in 2026 regular (traded)
SELECT gs.player_id, MAX(gs.player_name), string_agg(DISTINCT gs.team_code, '/'), COUNT(DISTINCT g.id) FROM game_stats gs JOIN games g ON g.id=gs.game_id
WHERE g.season_year=2026 AND g.series='REGULAR' AND gs.player_id IS NOT NULL GROUP BY 1 HAVING COUNT(DISTINCT gs.team_code)>1 LIMIT 20;
\echo === 6c. players-table team vs latest box team mismatch count
SELECT COUNT(*) FROM players p WHERE EXISTS (SELECT 1 FROM game_stats gs JOIN games g ON g.id=gs.game_id WHERE gs.player_id=p.id AND g.season_year=2026) AND p.team_code <> (SELECT gs.team_code FROM game_stats gs JOIN games g ON g.id=gs.game_id WHERE gs.player_id=p.id ORDER BY g.game_date DESC LIMIT 1);
\echo === 6d. box rows whose player_id is not in players table, and box name differs from players name
SELECT COUNT(DISTINCT gs.player_id) FILTER (WHERE p.id IS NULL) missing_in_players, COUNT(DISTINCT gs.player_id) FILTER (WHERE p.id IS NOT NULL AND p.name<>gs.player_name) name_diff FROM game_stats gs LEFT JOIN players p ON p.id=gs.player_id WHERE gs.player_id IS NOT NULL;
\echo === 7. game_stats player_name vs PA pitcher_name for same id differing
SELECT COUNT(*) FROM (SELECT DISTINCT pa.pitcher_id, pa.pitcher_name FROM plate_appearances pa) x JOIN players p ON p.id=x.pitcher_id WHERE p.name<>x.pitcher_name;
\echo === 8. PA pitcher team code consistency: pitcher_team_code vs box team for that pitcher in that game
SELECT COUNT(*) total, COUNT(*) FILTER (WHERE gs.team_code IS NULL) no_box_row, COUNT(*) FILTER (WHERE gs.team_code<>pa.pitcher_team_code) team_diff
FROM (SELECT DISTINCT game_id, pitcher_id, pitcher_team_code FROM plate_appearances WHERE pitcher_id IS NOT NULL AND season_year=2026) pa
LEFT JOIN game_stats gs ON gs.game_id=pa.game_id AND gs.player_id=pa.pitcher_id AND gs.stat_type='PITCHING';
SQL
}
main </dev/null
