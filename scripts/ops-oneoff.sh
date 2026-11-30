#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge). KAN-43 app metrics check: no data is written.
main() {
cd ~/doo_kbo_scraping_server || exit 1
C=(docker compose -f docker-compose.prod.yml)
PSQL() { "${C[@]}" exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"$1\""; }

echo '##### deployed commit'
git log --oneline -1
echo '##### migrations (last 4)'
PSQL 'SELECT name FROM migrations ORDER BY id DESC LIMIT 4;'
echo '##### app tables'
PSQL "SELECT table_name FROM information_schema.tables WHERE table_name IN ('app_events','app_event_metrics','app_daily_installs','action_logs') ORDER BY 1;"
PSQL 'SELECT (SELECT count(*) FROM app_events) AS events, (SELECT count(*) FROM app_event_metrics) AS metrics, (SELECT count(*) FROM app_daily_installs) AS installs;'
echo '##### POST /app-events (non-writing payloads)'
echo -n 'local empty batch: '; curl -s -w ' %{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{"events":[]}' http://localhost:3651/app-events
echo -n 'local invalid event: '; curl -s -w ' %{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{"events":[{"eventId":"bad"}]}' http://localhost:3651/app-events
CF=https://dd4ur987mn56u.cloudfront.net
echo -n 'cloudfront empty batch: '; curl -s -m 20 -w ' %{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{"events":[]}' $CF/app-events
echo -n 'cloudfront invalid event: '; curl -s -m 20 -w ' %{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{"events":[{"eventId":"bad"}]}' $CF/app-events
echo -n 'cloudfront /admin/app/meta without token: '; curl -s -m 20 -o /dev/null -w '%{http_code}\n' $CF/admin/app/meta
echo '##### app-metrics log lines'
"${C[@]}" logs --since 1h --no-color app 2>&1 | grep -iE 'AppMetrics|app-events|AppEvents' | tail -10
echo '##### done'
}
main </dev/null
