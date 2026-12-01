#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): app usage by screen/action for off-season planning.
main() {
cd ~/doo_kbo_scraping_server || exit 1
q() { docker compose -f docker-compose.prod.yml exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"$1\""; }
echo "== range and totals"
q "SELECT min(occurred_at), max(occurred_at), count(*), count(DISTINCT install_id) AS installs, count(DISTINCT session_id) AS sessions FROM app_events"
echo "== by day (KST) and type"
q "SELECT (occurred_at AT TIME ZONE 'Asia/Seoul')::date AS day, event_type, count(*), count(DISTINCT install_id) AS installs FROM app_events WHERE occurred_at > now() - interval '30 days' GROUP BY 1,2 ORDER BY 1,2"
echo "== by version"
q "SELECT app_version, platform, count(*), count(DISTINCT install_id) AS installs FROM app_events WHERE occurred_at > now() - interval '30 days' GROUP BY 1,2 ORDER BY 3 DESC"
echo "== screens/actions last 30 days"
q "SELECT event_type, name, count(*), count(DISTINCT install_id) AS installs, count(DISTINCT session_id) AS sessions FROM app_events WHERE occurred_at > now() - interval '30 days' GROUP BY 1,2 ORDER BY 1, 3 DESC LIMIT 80"
echo "== screen routes last 30 days"
q "SELECT name, route, count(*) FROM app_events WHERE occurred_at > now() - interval '30 days' AND event_type IN ('screen','tab') GROUP BY 1,2 ORDER BY 3 DESC LIMIT 40"
echo "== action params (source) last 30 days"
q "SELECT name, params->>'source' AS source, count(*) FROM app_events WHERE occurred_at > now() - interval '30 days' AND event_type = 'action' GROUP BY 1,2 ORDER BY 3 DESC LIMIT 40"
echo "== games: last finished and next scheduled"
q "SELECT season_year, series, status, min(game_date), max(game_date), count(*) FROM games WHERE season_year >= 2026 GROUP BY 1,2,3 ORDER BY 1,2,3"
}
main </dev/null
