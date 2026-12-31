#!/usr/bin/env bash
# One-off read-only (저장 안 된 전송 묶음의 시간대 호출 구성 합계): 합계 숫자만. 설치 id·질문 글은 출력하지 않음. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"' <<'SQL'
SELECT 'NOW', to_char(now(),'YYYY-MM-DD HH24:MI');
SELECT 'BURST', to_char(bucket_start,'MM-DD HH24'), method, route, status_code, sum(request_count) FROM request_metrics WHERE via='cloudfront' AND route NOT LIKE '/admin%' AND ((bucket_start >= '2026-12-28 11:00' AND bucket_start < '2026-12-28 13:00') OR (bucket_start >= '2026-12-29 11:00' AND bucket_start < '2026-12-29 12:00') OR bucket_start >= '2026-12-31 09:00') GROUP BY 2,3,4,5 ORDER BY 2, 6 DESC;
SELECT 'ASK', to_char(q.created_at,'MM-DD HH24'), count(*), count(DISTINCT q.install_id), bool_or(EXISTS (SELECT 1 FROM app_daily_installs d WHERE d.install_id=q.install_id)) known, count(DISTINCT q.install_id) FILTER (WHERE EXISTS (SELECT 1 FROM ask_record_questions p WHERE p.install_id=q.install_id AND p.created_at < '2026-12-28')) seen_before FROM ask_record_questions q WHERE q.created_at >= '2026-12-27' GROUP BY 2 ORDER BY 2;
SELECT 'NEWVER', app_version, count(DISTINCT install_id), min(day), max(day) FROM app_daily_installs WHERE day >= '2026-12-17' GROUP BY 2 ORDER BY 2;
SELECT 'PREVZERO', count(*) FROM generate_series('2026-12-04'::date,'2026-12-31'::date,'1 day') g(d) WHERE NOT EXISTS (SELECT 1 FROM app_daily_installs i WHERE i.day=g.d);
SQL
  echo "WARNERR $(docker compose -f docker-compose.prod.yml logs --no-color app 2>/dev/null | grep -cE 'WARN|ERROR') FLUSHFAIL $(docker compose -f docker-compose.prod.yml logs --no-color app 2>/dev/null | grep -c 'failed to flush')"
}
main </dev/null
