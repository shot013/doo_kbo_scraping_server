#!/usr/bin/env bash
# Read-only: 메모리 사용 내역(프로세스별 RSS·스왑)과 느린 요청 조회.
main() {
cd ~/doo_kbo_scraping_server
C="docker compose -f docker-compose.prod.yml"
Q() { $C exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -X -P pager=off -c \"$1\""; }
TOK=$(curl -s -m 3 -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')
echo "INSTANCE_ID=$(curl -s -m 3 -H "X-aws-ec2-metadata-token: $TOK" http://169.254.169.254/latest/meta-data/instance-id)"
echo "== per-process rss/swap (MB, top 15)"
for p in /proc/[0-9]*; do n=$(tr -d '\0' <$p/comm 2>/dev/null); r=$(awk '/VmRSS/{print $2}' $p/status 2>/dev/null); s=$(awk '/VmSwap/{print $2}' $p/status 2>/dev/null); [ -n "$r" ] && echo "$((r/1024)) $(( ${s:-0}/1024 )) $n"; done | sort -k1,1nr -k2,2nr | awk '{print "rss="$1" swap="$2" "$3}' | head -15
echo "== top by swap"
for p in /proc/[0-9]*; do n=$(tr -d '\0' <$p/comm 2>/dev/null); s=$(awk '/VmSwap/{print $2}' $p/status 2>/dev/null); [ -n "$s" ] && [ "$s" -gt 10240 ] && echo "$((s/1024)) $n"; done | sort -nr | head -10
echo "== snap/agents"; systemctl list-units --type=service --state=running --no-legend 2>/dev/null | awk '{print $1}' | tr '\n' ' '; echo
echo "== slow requests (max_ms > 2000)"
Q "SELECT bucket_start AT TIME ZONE 'Asia/Seoul' h, method, route, via, request_count, max_duration_ms FROM request_metrics WHERE bucket_minutes=60 AND max_duration_ms > 2000 ORDER BY 1"
echo "== hours with most requests per route in peak hour"
Q "SELECT min(bucket_start AT TIME ZONE 'Asia/Seoul') first_bucket FROM request_metrics"
echo "== app sessions/day"
Q "SELECT (occurred_at AT TIME ZONE 'Asia/Seoul')::date d, count(DISTINCT install_id) installs, count(DISTINCT session_id) sessions, count(*) events FROM app_events GROUP BY 1 ORDER BY 1"
echo "== logs around slow times"
$C logs --since 30h --no-color app 2>/dev/null | grep -v RouterExplorer | grep -v InstanceLoader | grep -i -E 'warn|error|chromium|naver|took|ms\)' | tail -30
}
main </dev/null
