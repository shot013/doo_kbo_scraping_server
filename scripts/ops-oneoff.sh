#!/usr/bin/env bash
# 읽기 전용: KAN-131 배포 뒤 타석 재분류 결과 확인 (SELECT와 공개 GET만).
main() {
cd ~/doo_kbo_scraping_server || exit 1
q() {
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres \
    sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -P pager=off -X -q'
}
q <<'SQL'
\echo === migration row
SELECT name FROM migrations WHERE name LIKE 'Reclassify%';
\echo === remaining misclassified (expect 0, 0)
SELECT COUNT(*) FILTER (WHERE result_text LIKE '%번트안타%' AND result<>'HIT') bunt_left,
       COUNT(*) FILTER (WHERE (result_text LIKE '%낫 아웃%' OR result_text LIKE '%낫아웃%') AND result<>'STRIKEOUT') k3_left,
       COUNT(*) FILTER (WHERE result='OTHER_OUT' AND NOT is_at_bat) unclassified
FROM plate_appearances;
\echo === per-game pitcher cross check vs box (2026 regular)
WITH pa AS (
  SELECT pa.game_id, pa.pitcher_id, COUNT(*) FILTER (WHERE is_at_bat) ab, COUNT(*) FILTER (WHERE result='HIT') h, COUNT(*) FILTER (WHERE result='STRIKEOUT') so
  FROM plate_appearances pa JOIN games g ON g.id=pa.game_id WHERE g.series='REGULAR' AND pa.season_year=2026 GROUP BY 1,2),
box AS (SELECT game_id, player_id, SUM(at_bats_against) ab, SUM(hits_allowed) h, SUM(strikeouts_pitched) so FROM game_stats WHERE stat_type='PITCHING' AND game_id IN (SELECT game_id FROM pa) GROUP BY 1,2)
SELECT COUNT(*) pairs, COUNT(*) FILTER (WHERE pa.so IS DISTINCT FROM box.so) so_diff, COUNT(*) FILTER (WHERE pa.h IS DISTINCT FROM box.h) h_diff, COUNT(*) FILTER (WHERE pa.ab IS DISTINCT FROM box.ab) ab_diff,
  SUM(box.so) box_so, SUM(pa.so) pa_so, SUM(box.h) box_h, SUM(pa.h) pa_h
FROM pa FULL JOIN box ON box.game_id=pa.game_id AND box.player_id=pa.pitcher_id;
\echo === batter cross check
WITH pa AS (SELECT pa.game_id, pa.batter_id, COUNT(*) FILTER (WHERE is_at_bat) ab, COUNT(*) FILTER (WHERE result='HIT') h
  FROM plate_appearances pa JOIN games g ON g.id=pa.game_id WHERE g.series='REGULAR' AND pa.season_year=2026 GROUP BY 1,2),
box AS (SELECT game_id, player_id, SUM(at_bats) ab, SUM(hits) h FROM game_stats WHERE stat_type='BATTING' AND game_id IN (SELECT game_id FROM pa) GROUP BY 1,2)
SELECT COUNT(*) pairs, COUNT(*) FILTER (WHERE pa.ab<>box.ab) ab_diff, COUNT(*) FILTER (WHERE pa.h<>box.h) h_diff, SUM(box.h) box_h, SUM(pa.h) pa_h
FROM pa JOIN box ON box.game_id=pa.game_id AND box.player_id=pa.batter_id;
\echo === sample pitchers: official K vs PA K
SELECT s.player_name, s.strikeouts_pitched official, COUNT(*) FILTER (WHERE pa.result='STRIKEOUT') pa_k
FROM season_pitching_stats s JOIN players p ON p.team_code=s.team_code AND p.name=s.player_name AND p.position='PITCHER'
JOIN plate_appearances pa ON pa.pitcher_id=p.id AND pa.season_year=2026 JOIN games g ON g.id=pa.game_id AND g.series='REGULAR'
WHERE s.season_year=2026 AND s.player_name IN ('라일리','로드리게스','벤자민','안우진','고영표','곽빈') GROUP BY 1,2 ORDER BY 2 DESC;
SQL
echo "=== API /players/55903 vsBatterStats head"
curl -s 'http://localhost:3651/players/55903' | head -c 700; echo
curl -s -o /dev/null -w 'health %{http_code}\n' 'http://localhost:3651/games?limit=1'
}
main </dev/null
