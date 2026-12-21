#!/usr/bin/env bash
# One-off read-only (기록 질문 선수 소속 확인, 2026-12-21 KST): 박동원 선수 명단·이동 공시, 명단 갱신 시각, 이동 공시와 명단 팀이 다른 선수 수. 공개 선수 정보만, 질문 글·설치 id 출력 없음. 쓰기 없음, 외부 요청 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  cat > /tmp/roster_check.sql <<'SQL'
\pset pager off
SELECT id, team_code, name, position, back_number, created_at, updated_at FROM players WHERE name = '박동원';
SELECT announced_on, category_code, category_name, team_code, player_name, note, created_at FROM player_transactions WHERE player_name = '박동원' ORDER BY announced_on;
SELECT category_code, category_name, count(*), min(announced_on), max(announced_on) FROM player_transactions WHERE announced_on >= '2026-10-01' GROUP BY 1,2 ORDER BY 1;
SELECT date_trunc('hour', updated_at) h, team_code, count(*) FROM players WHERE updated_at >= now() - interval '2 day' GROUP BY 1,2 ORDER BY 1,2;
SELECT count(*) total, count(*) FILTER (WHERE updated_at < now() - interval '2 day') stale_2d FROM players;
-- 최근 공시(트레이드·FA 계약 등)의 선수가 명단에서 어느 팀인지: 같은 이름 행 기준
SELECT t.announced_on, t.category_name, t.team_code tx_team, t.player_name, t.note, string_agg(p.team_code || ':' || to_char(p.updated_at AT TIME ZONE 'Asia/Seoul','MM-DD HH24:MI'), ',') roster
FROM player_transactions t LEFT JOIN players p ON p.name = t.player_name
WHERE t.announced_on >= '2026-11-01' AND t.category_name NOT LIKE '%자격%'
GROUP BY 1,2,3,4,5 ORDER BY 1 DESC LIMIT 60;
SQL
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < /tmp/roster_check.sql
  docker compose -f docker-compose.prod.yml logs --since 30h --no-color app | grep -i 'roster' | tail -20
}
main </dev/null
