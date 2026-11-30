#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge). Server repo review: aggregate SELECTs, log line counts and local GET
# sizes only. Nothing is written or restarted, and no secret values or personal data are printed.
main() {
cd ~/doo_kbo_scraping_server || exit 1
C="docker compose -f docker-compose.prod.yml"
B=http://localhost:3651

echo '##### deployed commit'
git log --oneline -1

echo '##### H1 host memory, disk, uptime'
free -m | sed -n 1,3p
df -h / | tail -1
uptime

echo '##### H2 containers'
docker stats --no-stream --format '{{.Name}} mem={{.MemUsage}} ({{.MemPerc}}) cpu={{.CPUPerc}} pids={{.PIDs}}'
for id in $($C ps -q); do
  docker inspect -f '{{.Name}} restarts={{.RestartCount}} started={{.State.StartedAt}} oom={{.State.OOMKilled}} log={{.HostConfig.LogConfig.Type}} logopts={{.HostConfig.LogConfig.Config}} mem_limit={{.HostConfig.Memory}}' "$id"
  p=$(docker inspect -f '{{.LogPath}}' "$id")
  sudo -n du -h "$p" 2>/dev/null | awk '{print "  container log size " $1}'
done

echo '##### H3 disk usage by docker and backups'
docker system df
du -sh ~/backups 2>/dev/null | awk '{print "backups dir " $1}'
ls ~/backups 2>/dev/null | wc -l | awk '{print "backup files " $1}'

echo '##### A1 app container clock'
$C exec -T app node -p 'Intl.DateTimeFormat().resolvedOptions().timeZone + " getFullYear=" + new Date().getFullYear() + " node=" + process.version + " now=" + new Date().toISOString()'

echo '##### A2 env flags (names only, no secret values)'
for k in SENTRY_DSN CLOUDFRONT_ORIGIN_SECRET ADMIN_WEB_ORIGINS NODE_ENV; do
  if grep -q "^$k=..*" .env; then echo "$k: set"; else echo "$k: not set"; fi
done
if grep -qi "^DB_SYNCHRONIZE=[\"']\{0,1\}true" .env; then echo 'DB_SYNCHRONIZE: true'; else echo 'DB_SYNCHRONIZE: not true'; fi
v=$(grep '^CACHE_TTL_MS=' .env | cut -d= -f2- | tr -d "'\"")
case "$v" in
  '') echo 'CACHE_TTL_MS: not set' ;;
  *[!0-9]*) echo 'CACHE_TTL_MS: set (non-numeric)' ;;
  *) echo "CACHE_TTL_MS: $v" ;;
esac

echo '##### A3 app log line counts (current container, up to 48h)'
L=$($C logs --since 48h --no-color app 2>&1)
printf '%s\n' "$L" | wc -l | awk '{print "lines " $1}'
for p in ' ERROR ' ' WARN ' 'failed to flush' 'Failed to enrich games from Naver' 'Naver request got no response' 'Naver request failed' 'scrape failed' 'Batch upsert failed' 'Duplicate season' 'still running' 'Skipping malformed' 'Skipping line score' 'Box score scrape failed' 'heap out of memory' 'QueryFailedError'; do
  printf '%-40s %s\n' "$p" "$(printf '%s\n' "$L" | grep -c -- "$p")"
done
L=

echo '##### A4 local GET sizes and timings'
for p in '/games?limit=1' '/standings' '/teams' '/records/batters' '/records/pitchers' '/players?limit=500' '/players?limit=1000' '/season-stats/batters?limit=1000' '/game-results/recent'; do
  printf '%-36s ' "$p"
  curl -s -o /dev/null -m 30 -w '%{http_code} %{size_download}B %{time_total}s\n' "$B$p"
done
curl -s -m 10 "$B/examples" | python3 -c 'import sys, json
d = json.load(sys.stdin)
print("examples stored:", len(d) if isinstance(d, list) else "n/a")'

echo '##### SQL (read-only session)'
$C exec -T postgres sh -c 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' <<'SQL'
SET default_transaction_read_only = on;
SET statement_timeout = '30s';
\pset pager off
\pset footer off
\echo ##### S0 database and table sizes
SELECT pg_size_pretty(pg_database_size(current_database())) AS database_size;
SELECT c.relname AS table_name, pg_size_pretty(pg_total_relation_size(c.oid)) AS total_size, c.reltuples::bigint AS est_rows
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY pg_total_relation_size(c.oid) DESC;
\echo ##### S1 games by season, series, status
SELECT season_year, series, status, count(*) FROM games GROUP BY 1,2,3 ORDER BY 1,2,3;
\echo ##### S1b same date and teams more than once (id suffix:status)
SELECT suffixes, count(*) AS groups FROM (
  SELECT game_date, away_team_code, home_team_code, string_agg(right(id,1) || ':' || status, ',' ORDER BY id) AS suffixes
  FROM games GROUP BY 1,2,3 HAVING count(*) > 1) t GROUP BY 1 ORDER BY 2 DESC LIMIT 15;
\echo ##### S1c games not final although the date has passed (KST)
SELECT season_year, series, status, count(*), min(game_date), max(game_date) FROM games
WHERE status IN ('SCHEDULED','IN_PROGRESS') AND game_date < (now() AT TIME ZONE 'Asia/Seoul')::date GROUP BY 1,2,3 ORDER BY 1,2,3;
\echo ##### S1d id suffix distribution and created_at overwrite check (2026)
SELECT right(id,1) AS id_suffix, count(*) FROM games WHERE season_year = 2026 GROUP BY 1 ORDER BY 1;
SELECT count(*) AS games_2026, count(*) FILTER (WHERE created_at = updated_at) AS created_eq_updated, min(created_at) AS min_created, max(created_at) AS max_created, min(game_date) AS first_game, max(game_date) AS last_game FROM games WHERE season_year = 2026;
\echo ##### S2 finished games missing a starter name
SELECT season_year, series, count(*) AS finished, count(*) FILTER (WHERE home_starter_pitcher IS NULL OR away_starter_pitcher IS NULL) AS missing_starter FROM games WHERE status = 'FINISHED' GROUP BY 1,2 ORDER BY 1,2;
\echo ##### S3 season stats
SELECT 'batting' AS kind, season_year, count(*) AS row_count, max(games) AS max_games, count(*) FILTER (WHERE qualified) AS qualified, max(updated_at) AS last_update FROM season_batting_stats GROUP BY 2
UNION ALL
SELECT 'pitching', season_year, count(*), max(games), count(*) FILTER (WHERE qualified), max(updated_at) FROM season_pitching_stats GROUP BY 2 ORDER BY 1,2;
SELECT 'batting rows per team 2026' AS label, string_agg(team_code || '=' || n, ' ' ORDER BY team_code) AS per_team FROM (SELECT team_code, count(*) n FROM season_batting_stats WHERE season_year = 2026 GROUP BY 1) t
UNION ALL
SELECT 'pitching rows per team 2026', string_agg(team_code || '=' || n, ' ' ORDER BY team_code) FROM (SELECT team_code, count(*) n FROM season_pitching_stats WHERE season_year = 2026 GROUP BY 1) t;
SELECT 'batting rows not refreshed in the latest run 2026' AS label, count(*) FROM season_batting_stats WHERE season_year = 2026 AND updated_at < (SELECT max(updated_at) - interval '2 hours' FROM season_batting_stats WHERE season_year = 2026)
UNION ALL
SELECT 'pitching rows not refreshed in the latest run 2026', count(*) FROM season_pitching_stats WHERE season_year = 2026 AND updated_at < (SELECT max(updated_at) - interval '2 hours' FROM season_pitching_stats WHERE season_year = 2026);
\echo ##### S4 players (roster)
SELECT string_agg(team_code || '=' || n, ' ' ORDER BY team_code) AS players_per_team, sum(n) AS total FROM (SELECT team_code, count(*) n FROM players GROUP BY 1) t;
SELECT count(*) AS same_team_same_name_groups FROM (SELECT team_code, name FROM players GROUP BY 1,2 HAVING count(*) > 1) t;
SELECT count(*) AS players, count(*) FILTER (WHERE updated_at < now() - interval '3 days') AS not_seen_3d, count(*) FILTER (WHERE updated_at < now() - interval '30 days') AS not_seen_30d, max(updated_at) AS last_update FROM players;
\echo ##### S5 play-by-play completeness against line scores
WITH ls AS (SELECT game_id, max(jsonb_array_length(innings)) AS innings FROM game_line_scores GROUP BY 1),
     pa AS (SELECT game_id, max(inning) AS max_inning, count(*) AS pas FROM plate_appearances GROUP BY 1),
     ev AS (SELECT game_id, max(inning) AS max_inning, count(*) AS events FROM game_events GROUP BY 1)
SELECT count(*) AS games_with_line_score,
       count(*) FILTER (WHERE pa.game_id IS NULL) AS no_plate_appearances,
       count(*) FILTER (WHERE pa.max_inning < ls.innings) AS pa_innings_short,
       count(*) FILTER (WHERE ev.game_id IS NULL) AS no_events,
       count(*) FILTER (WHERE ev.max_inning < ls.innings) AS event_innings_short,
       min(pa.pas) AS min_pas, round(avg(pa.pas)) AS avg_pas, max(pa.pas) AS max_pas
FROM ls LEFT JOIN pa USING (game_id) LEFT JOIN ev USING (game_id);
SELECT count(DISTINCT game_id) AS games_with_pa, count(*) AS pa_rows, count(*) FILTER (WHERE batter_id IS NULL) AS null_batter, count(*) FILTER (WHERE pitcher_id IS NULL) AS null_pitcher, count(*) FILTER (WHERE batter_name LIKE '#%' OR batter_name = '') AS unnamed_batter, count(*) FILTER (WHERE pitcher_name LIKE '#%' OR pitcher_name = '') AS unnamed_pitcher FROM plate_appearances;
\echo ##### S6 finished games without derived data
SELECT g.season_year, count(*) AS finished,
       count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM game_line_scores l WHERE l.game_id = g.id)) AS no_line_score,
       count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM game_stats s WHERE s.game_id = g.id)) AS no_box_score,
       count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM plate_appearances p WHERE p.game_id = g.id)) AS no_pa,
       count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM game_previews v WHERE v.game_id = g.id)) AS no_preview
FROM games g WHERE g.status = 'FINISHED' GROUP BY 1 ORDER BY 1;
\echo ##### S7 box score pitchers versus relay pitchers per team-game
WITH pa AS (SELECT game_id, pitcher_team_code AS team, count(DISTINCT pitcher_id) n FROM plate_appearances WHERE pitcher_id IS NOT NULL GROUP BY 1,2),
     gs AS (SELECT game_id, team_code AS team, count(*) n FROM game_stats WHERE stat_type = 'PITCHING' GROUP BY 1,2)
SELECT count(*) AS team_games, count(*) FILTER (WHERE pa.n > gs.n) AS box_has_fewer, count(*) FILTER (WHERE pa.n < gs.n) AS box_has_more FROM pa JOIN gs USING (game_id, team);
\echo ##### S7b box score batters versus relay batters per team-game
WITH pa AS (SELECT game_id, batter_team_code AS team, count(DISTINCT batter_id) n FROM plate_appearances WHERE batter_id IS NOT NULL GROUP BY 1,2),
     gs AS (SELECT game_id, team_code AS team, count(*) n FROM game_stats WHERE stat_type = 'BATTING' GROUP BY 1,2)
SELECT count(*) AS team_games, count(*) FILTER (WHERE pa.n > gs.n) AS box_has_fewer, count(*) FILTER (WHERE pa.n < gs.n) AS box_has_more FROM pa JOIN gs USING (game_id, team);
\echo ##### S8 box score rows per game and columns that are never filled
SELECT count(*) AS games, min(n) AS min_rows, round(avg(n)) AS avg_rows, max(n) AS max_rows, count(*) FILTER (WHERE n > 20) AS games_over_20_rows FROM (SELECT game_id, count(*) n FROM game_stats GROUP BY 1) t;
SELECT count(*) AS row_count, count(home_runs) AS home_runs, count(doubles) AS doubles, count(triples) AS triples, count(walks) AS walks, count(strikeouts) AS strikeouts, count(stolen_bases) AS stolen_bases, count(hit_by_pitch) AS hbp, count(player_no) AS player_no, count(raw_stats) AS raw_stats, count(player_id) AS player_id FROM game_stats;
\echo ##### S9 scrape health, last 30 days
SELECT source_name, count(*) AS runs, count(*) FILTER (WHERE status = 'FAILURE') AS failures, round(100.0 * count(*) FILTER (WHERE status = 'FAILURE') / count(*), 1) AS fail_pct, round(avg(duration_ms)) AS avg_ms, max(duration_ms) AS max_ms, max(scraped_at) AS last_run, max(scraped_at) FILTER (WHERE status = 'SUCCESS') AS last_success
FROM scrape_source_health WHERE scraped_at >= now() - interval '30 days' GROUP BY 1 ORDER BY 1;
\echo ##### S9b naver sources by week (KST)
SELECT source_name, to_char(date_trunc('week', scraped_at AT TIME ZONE 'Asia/Seoul'), 'YYYY-MM-DD') AS week, count(*) AS runs, count(*) FILTER (WHERE status = 'FAILURE') AS failures FROM scrape_source_health WHERE source_name LIKE 'naver%' GROUP BY 1,2 ORDER BY 1,2;
\echo ##### S9c most common failure messages, last 30 days
SELECT source_name, left(regexp_replace(error_message, '[0-9]{8}[A-Za-z]{4}[0-9]+', '<id>', 'g'), 100) AS message, count(*) FROM scrape_source_health WHERE status = 'FAILURE' AND scraped_at >= now() - interval '30 days' GROUP BY 1,2 ORDER BY 3 DESC LIMIT 12;
\echo ##### S9d runs since 2026-12-01 00:00 KST and health table size
SELECT source_name, status, count(*) FROM scrape_source_health WHERE scraped_at >= '2026-11-30 15:00:00+00' GROUP BY 1,2 ORDER BY 1,2;
SELECT count(*) AS health_rows, min(scraped_at) AS oldest, count(*) FILTER (WHERE status = 'SUCCESS' AND error_message IS NOT NULL) AS success_with_partial_failure FROM scrape_source_health;
\echo ##### S10 request metrics
SELECT count(*) AS row_count, min(bucket_start) AS oldest, max(bucket_start) AS newest, count(DISTINCT route) AS routes, count(DISTINCT method) AS methods FROM request_metrics;
SELECT via, sum(request_count) AS requests_24h FROM request_metrics WHERE bucket_start >= now() - interval '24 hours' GROUP BY 1 ORDER BY 2 DESC;
SELECT (status_code / 100) || 'xx' AS status_class, sum(request_count) AS requests_24h FROM request_metrics WHERE bucket_start >= now() - interval '24 hours' GROUP BY 1 ORDER BY 1;
SELECT method, left(route, 60) AS route, via, sum(request_count) AS requests_24h, round(sum(total_duration_ms) / NULLIF(sum(request_count), 0)) AS avg_ms, max(max_duration_ms) AS max_ms FROM request_metrics WHERE bucket_start >= now() - interval '24 hours' GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 20;
\echo ##### S11 server error log
SELECT count(*) AS row_count, min(occurred_at) AS oldest, max(occurred_at) AS newest FROM server_error_logs;
SELECT status_code, method, left(route, 50) AS route, via, count(*) FROM server_error_logs GROUP BY 1,2,3,4 ORDER BY 5 DESC LIMIT 12;
SELECT left(regexp_replace(regexp_replace(coalesce(message, ''), E'[\\n\\r]+', ' ', 'g'), '"[^"]*"', '"<v>"', 'g'), 90) AS message, count(*) FROM server_error_logs GROUP BY 1 ORDER BY 2 DESC LIMIT 10;
\echo ##### S12 app events
SELECT count(*) AS events, count(DISTINCT install_id) AS installs, count(DISTINCT session_id) AS sessions, min(occurred_at) AS oldest, max(occurred_at) AS newest, max(created_at) AS last_received FROM app_events;
SELECT event_type, count(*) AS events, count(DISTINCT name) AS names FROM app_events GROUP BY 1 ORDER BY 2 DESC;
SELECT left(app_version, 20) AS app_version, platform, count(DISTINCT install_id) AS installs FROM app_daily_installs GROUP BY 1,2 ORDER BY 3 DESC LIMIT 8;
SELECT (SELECT count(*) FROM app_daily_installs) AS daily_install_rows, (SELECT count(*) FROM app_event_metrics) AS metric_rows, (SELECT coalesce(sum(event_count), 0) FROM app_event_metrics) AS metric_event_sum;
\echo ##### S13 database metrics
SELECT (SELECT count(*) FROM db_queries) AS known_queries, (SELECT count(*) FROM db_query_metrics) AS metric_rows, (SELECT min(bucket_start) FROM db_query_metrics) AS oldest, (SELECT max(bucket_start) FROM db_query_metrics) AS newest;
SELECT dealloc, stats_reset FROM pg_stat_statements_info;
SELECT left(regexp_replace(q.query, '\s+', ' ', 'g'), 120) AS query, sum(m.calls) AS calls, round(sum(m.total_exec_ms)::numeric) AS total_ms, round((sum(m.total_exec_ms) / NULLIF(sum(m.calls), 0))::numeric, 1) AS mean_ms, round(max(m.max_exec_ms)::numeric) AS max_ms
FROM db_query_metrics m JOIN db_queries q USING (query_id) GROUP BY 1 ORDER BY sum(m.total_exec_ms) DESC LIMIT 15;
\echo ##### S14 postgres settings, connections, vacuum, schema
SELECT name, setting, unit FROM pg_settings WHERE name IN ('shared_buffers','work_mem','maintenance_work_mem','max_connections','effective_cache_size','pg_stat_statements.max','autovacuum','log_min_duration_statement','statement_timeout','idle_in_transaction_session_timeout','TimeZone') ORDER BY 1;
SELECT state, count(*) FROM pg_stat_activity WHERE datname = current_database() GROUP BY 1 ORDER BY 2 DESC;
SELECT 'current role is superuser' AS label, usesuper FROM pg_user WHERE usename = current_user;
SELECT relname, n_live_tup, n_dead_tup, last_autovacuum, last_autoanalyze FROM pg_stat_user_tables ORDER BY n_dead_tup DESC LIMIT 8;
SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename IN ('plate_appearances','game_stats') ORDER BY tablename, indexname;
SELECT count(*) AS migrations, max(name) FILTER (WHERE id = (SELECT max(id) FROM migrations)) AS latest FROM migrations;
\echo ##### S15 standings and previews
SELECT season_year, count(*) AS teams, sum(wins) AS wins, sum(losses) AS losses, sum(draws) AS draws, min(games_played) AS min_games, max(games_played) AS max_games, count(*) FILTER (WHERE batting_average = 0 OR era = 0) AS zero_stats, max(calculated_at) AS last_calculated FROM standings GROUP BY 1 ORDER BY 1;
SELECT count(*) AS previews, min(scraped_at) AS oldest, max(scraped_at) AS newest, count(*) FILTER (WHERE home_pitcher_name IS NULL OR away_pitcher_name IS NULL) AS missing_pitcher FROM game_previews;
\echo ##### end of sql
SQL
echo '##### done'
}
main </dev/null
