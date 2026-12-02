#!/usr/bin/env bash
# 읽기 전용: 선수 상대 기록 정합성 점검 2차 (SELECT와 공개 GET만).
main() {
cd ~/doo_kbo_scraping_server || exit 1
q() {
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres \
    sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -P pager=off -X -q'
}
qa() {
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres \
    sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -q -tA'
}
q <<'SQL'
\echo === A. box-only batter pairs with AB>0 (2026 regular)
WITH pa AS (SELECT DISTINCT game_id, batter_id FROM plate_appearances WHERE season_year=2026)
SELECT COUNT(*) FILTER (WHERE gs.at_bats>0) box_only_with_ab, SUM(gs.at_bats) ab, SUM(gs.hits) h
FROM game_stats gs JOIN games g ON g.id=gs.game_id LEFT JOIN pa ON pa.game_id=gs.game_id AND pa.batter_id=gs.player_id
WHERE gs.stat_type='BATTING' AND g.series='REGULAR' AND g.season_year=2026 AND pa.batter_id IS NULL;
\echo === B. dropped-third-strike texts not counted as strikeout (2026 regular)
SELECT COUNT(*) FILTER (WHERE (result_text LIKE '%낫 아웃%' OR result_text LIKE '%낫아웃%') AND result<>'STRIKEOUT') k3_missed,
       COUNT(*) FILTER (WHERE result='STRIKEOUT') k_counted,
       COUNT(*) FILTER (WHERE result_text LIKE '%번트안타%') bunt_hits,
       COUNT(*) FILTER (WHERE result_text LIKE '%타격방해%') interference,
       COUNT(*) FILTER (WHERE result_text LIKE '%희생%' AND result_text LIKE '%실책%') sac_err
FROM plate_appearances pa JOIN games g ON g.id=pa.game_id WHERE g.series='REGULAR' AND pa.season_year=2026;
\echo === B2. all result texts with 낫
SELECT result_text, result, is_at_bat, COUNT(*) FROM plate_appearances WHERE result_text LIKE '%낫%' GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 15;
\echo === B3. per-game pitcher SO diff after counting dropped-third-strike as K
WITH pa AS (
  SELECT pa.game_id, pa.pitcher_id, COUNT(*) FILTER (WHERE result='STRIKEOUT' OR result_text LIKE '%낫 아웃%' OR result_text LIKE '%낫아웃%') so
  FROM plate_appearances pa JOIN games g ON g.id=pa.game_id WHERE g.series='REGULAR' AND pa.season_year=2026 GROUP BY 1,2),
box AS (SELECT game_id, player_id, SUM(strikeouts_pitched) so FROM game_stats WHERE stat_type='PITCHING' AND game_id IN (SELECT game_id FROM pa) GROUP BY 1,2)
SELECT COUNT(*) pairs, COUNT(*) FILTER (WHERE pa.so IS DISTINCT FROM box.so) so_diff, SUM(box.so) box_so, SUM(pa.so) pa_so_fixed
FROM pa FULL JOIN box ON box.game_id=pa.game_id AND box.player_id=pa.pitcher_id;
\echo === C. pitcher K vs season: PA-based K (current rule) vs official season K, top 15 by season K
WITH k AS (SELECT pa.pitcher_id, COUNT(*) FILTER (WHERE result='STRIKEOUT') k_now,
   COUNT(*) FILTER (WHERE result='STRIKEOUT' OR result_text LIKE '%낫 아웃%' OR result_text LIKE '%낫아웃%') k_fix,
   COUNT(*) FILTER (WHERE is_at_bat) ab, COUNT(*) pa
   FROM plate_appearances pa JOIN games g ON g.id=pa.game_id WHERE g.series='REGULAR' AND pa.season_year=2026 GROUP BY 1)
SELECT s.team_code, s.player_name, p.id, s.strikeouts_pitched s_k, k.k_now, k.k_fix, k.ab, k.pa,
  round(k.k_now::numeric/k.ab,3) rate_now_ab, round(k.k_fix::numeric/k.pa,3) rate_fix_pa
FROM season_pitching_stats s JOIN players p ON p.team_code=s.team_code AND p.name=s.player_name AND p.position='PITCHER' LEFT JOIN k ON k.pitcher_id=p.id
WHERE s.season_year=2026 ORDER BY s.strikeouts_pitched DESC LIMIT 15;
\echo === D. 황성빈 and players missing from players table
SELECT id, team_code, name, position FROM players WHERE name IN ('황성빈');
SELECT DISTINCT gs.player_id, gs.player_name, gs.team_code FROM game_stats gs LEFT JOIN players p ON p.id=gs.player_id WHERE p.id IS NULL ORDER BY 3;
\echo === E. same-team same-name players and their season stat rows
SELECT p.team_code, p.name, string_agg(p.id||':'||p.position, ', ') FROM players p GROUP BY 1,2 HAVING COUNT(*)>1;
\echo === F. batter-vs-pitcher matchup rows split by team (traded pitchers, 2026)
SELECT pitcher_id, MAX(pitcher_name), string_agg(DISTINCT pitcher_team_code,'/') FROM plate_appearances WHERE season_year=2026 GROUP BY 1 HAVING COUNT(DISTINCT pitcher_team_code)>1;
\echo === G. 레이예스 vs-team: box per opponent (AB,H) for cross-check with KBO
SELECT CASE WHEN gs.team_code=g.home_team_code THEN g.away_team_code ELSE g.home_team_code END opp, COUNT(DISTINCT g.id) g, SUM(at_bats) ab, SUM(hits) h, round(SUM(hits)::numeric/SUM(at_bats),3) avg
FROM game_stats gs JOIN games g ON g.id=gs.game_id JOIN players p ON p.id=gs.player_id
WHERE p.name='레이예스' AND p.team_code='LT' AND gs.stat_type='BATTING' AND g.season_year=2026 AND g.series='REGULAR' GROUP BY 1 ORDER BY 1;
SQL
for spec in "LT|레이예스" "WO|데이비슨" "OB|곽빈" "KT|고영표"; do
  team=${spec%%|*}; name=${spec##*|}
  id=$(printf "SELECT id FROM players WHERE team_code='%s' AND name='%s' LIMIT 1;\n" "$team" "$name" | qa | tr -d '[:space:]')
  echo "=== API /players/${id} (${team} ${name})"
  curl -s "http://localhost:3651/players/${id}" | head -c 6000; echo
done
}
main </dev/null
