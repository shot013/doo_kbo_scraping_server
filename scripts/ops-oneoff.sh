#!/usr/bin/env bash
# Read-only: 서버 수용 인원 가늠용 사양·부하·요청 지표 조회.
main() {
cd ~/doo_kbo_scraping_server
C="docker compose -f docker-compose.prod.yml"
Q() { $C exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -X -P pager=off -c \"$1\""; }
echo "== instance"
TOK=$(curl -s -m 3 -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')
for k in instance-type placement/availability-zone; do echo "$k: $(curl -s -m 3 -H "X-aws-ec2-metadata-token: $TOK" http://169.254.169.254/latest/meta-data/$k)"; done
nproc; lscpu | grep -E 'Model name|Thread|^CPU\(s\)'; uptime; free -m; swapon --show; df -h / | tail -1
echo "== vmstat 5x6"; vmstat 5 6
echo "== docker stats"; docker stats --no-stream --format '{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}'
echo "== oom"; sudo -n journalctl -k --since '30 days ago' 2>/dev/null | grep -i -E 'out of memory|oom-kill' | tail -5; echo "(end)"
echo "== restarts"; docker inspect -f '{{.Name}} restarts={{.RestartCount}} started={{.State.StartedAt}}' $($C ps -q)
echo "== db size"; Q "SELECT pg_size_pretty(pg_database_size(current_database()))"; Q "SHOW shared_buffers"; Q "SHOW max_connections"
Q "SELECT relname, pg_size_pretty(pg_total_relation_size(relid)) sz, n_live_tup FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 8"
echo "== request_metrics daily (last 45d)"
Q "SELECT (bucket_start AT TIME ZONE 'Asia/Seoul')::date d, sum(request_count) req, round(sum(total_duration_ms)::numeric/nullif(sum(request_count),0),1) avg_ms, max(max_duration_ms) max_ms FROM request_metrics WHERE bucket_minutes=60 AND bucket_start > now()-interval '45 days' GROUP BY 1 ORDER BY 1"
echo "== peak hours"
Q "SELECT bucket_start AT TIME ZONE 'Asia/Seoul' h, sum(request_count) req, max(max_duration_ms) max_ms FROM request_metrics WHERE bucket_minutes=60 GROUP BY 1 ORDER BY 2 DESC LIMIT 8"
echo "== by route 30d"
Q "SELECT method, route, via, sum(request_count) req, round(sum(total_duration_ms)::numeric/nullif(sum(request_count),0),1) avg_ms, max(max_duration_ms) max_ms FROM request_metrics WHERE bucket_minutes=60 AND bucket_start > now()-interval '30 days' GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 30"
echo "== duration bucket sample"; Q "SELECT duration_buckets FROM request_metrics ORDER BY id DESC LIMIT 1"
echo "== app installs/active"
Q "SELECT * FROM app_daily_installs ORDER BY 1 DESC LIMIT 10"
Q "SELECT (occurred_at AT TIME ZONE 'Asia/Seoul')::date d, count(*) ev FROM app_events GROUP BY 1 ORDER BY 1 DESC LIMIT 10" 2>&1 | head -15
Q "SELECT column_name FROM information_schema.columns WHERE table_name='app_events'"
echo "== pg_stat_statements top"
Q "SELECT calls, round(mean_exec_time::numeric,1) mean_ms, round(total_exec_time::numeric) total_ms, left(regexp_replace(query,'\s+',' ','g'),90) q FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 12"
echo "== single GET timings (warm)"
for p in '/games?limit=20' '/standings' '/teams' '/players?limit=500' '/records/batters' '/player-movements'; do
  for i in 1 2; do curl -s -o /dev/null -w "$p %{http_code} %{time_total}s %{size_download}B\n" "http://localhost:3651$p"; done
done
echo "== scrape timing in logs (24h)"
$C logs --since 24h --no-color app 2>/dev/null | grep -i -E 'scrap|cron|chromium' | tail -25
}
main </dev/null
