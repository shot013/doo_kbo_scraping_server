#!/usr/bin/env bash
# One-off read-only: 관리자 웹 DB 화면과 같은 집계로 평균 200ms 이상인 쿼리 조회
q() { docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F " | "' <<<"$1"; }
F="NOT (q.query ILIKE '%pg_stat_statements%' OR q.query ~* '\\m(db_queries|db_query_metrics)' OR q.query ~* '\\m(from|join)\\s+(pg_catalog\\.)?pg_[a-z_]+' OR q.query ~* '\\m(pg_catalog|information_schema)\"?\\.' OR q.query ~* '\\mlast_value\\s*,\\s*is_called\\s+from\\M' OR q.query ~* '\\m(from|into)\\s+\"?migrations\\M' OR q.query ~* '^\\s*select\\s+(\\*\\s+from\\s+)?(version|current_schema)\\(\\)\\s*\$')"
main() {
  cd ~/doo_kbo_scraping_server
  echo "--- now $(TZ=Asia/Seoul date '+%F %T')"
  q "SELECT 'data', to_char(min(bucket_start),'MM-DD HH24:MI'), to_char(max(bucket_start),'MM-DD HH24:MI'), count(DISTINCT query_id) FROM db_query_metrics;"
  for p in "today|date_trunc('day',now())" "7d|date_trunc('day',now())-interval '6 days'" "30d|date_trunc('day',now())-interval '29 days'" "all|'2000-01-01'::timestamptz"; do
    echo "[${p%%|*}: query_id, calls, avg, max, total | summary]"
    q "WITH a AS (SELECT m.query_id, sum(m.calls) c, sum(m.total_exec_ms) t, max(m.max_exec_ms) x FROM db_query_metrics m JOIN db_queries q USING (query_id) WHERE m.bucket_start >= ${p#*|} AND $F GROUP BY 1) SELECT query_id, c, round((t/c)::numeric,1), round(x::numeric,1), round(t::numeric) FROM a WHERE t/c >= 200 ORDER BY t/c DESC;"
    q "WITH a AS (SELECT m.query_id, sum(m.calls) c, sum(m.total_exec_ms) t FROM db_query_metrics m JOIN db_queries q USING (query_id) WHERE m.bucket_start >= ${p#*|} AND $F GROUP BY 1) SELECT 'total', count(*), count(*) FILTER (WHERE t/c>=200), count(*) FILTER (WHERE t/c>=100 AND t/c<200) FROM a;"
  done
  S="SELECT m.query_id FROM db_query_metrics m JOIN db_queries q USING (query_id) WHERE $F AND m.bucket_start >= date_trunc('day',now())-interval '29 days' GROUP BY 1 HAVING sum(m.total_exec_ms)/sum(m.calls) >= 200"
  echo "[text]"
  q "SELECT query_id, to_char(first_seen_at,'MM-DD HH24:MI'), to_char(last_seen_at,'MM-DD HH24:MI'), length(query), left(regexp_replace(query,'\\s+',' ','g'),700) FROM db_queries WHERE query_id IN ($S);"
  echo "[tails]"
  q "SELECT query_id, right(regexp_replace(query,'\\s+',' ','g'),500) FROM db_queries WHERE length(query)>700 AND query_id IN ($S);"
  echo "[buckets]"
  q "SELECT m.query_id, to_char(m.bucket_start,'MM-DD HH24:MI'), m.bucket_minutes, m.calls, round((m.total_exec_ms/m.calls)::numeric,1), round(m.max_exec_ms::numeric,1) FROM db_query_metrics m WHERE m.query_id IN ($S) AND m.bucket_start >= date_trunc('day',now())-interval '29 days' ORDER BY 1, m.bucket_start DESC LIMIT 250;"
}
main </dev/null
