#!/usr/bin/env bash
# One-off read-only (KAN-167 파인튜닝, 2026-12-21 KST): 기록 질문이 읽는 공개 기록 5개 표(선수·경기·순위·시즌 기록)를 덤프해 학습·시험 DB 사본을 만든다. 질문 글·설치 id는 출력하지 않음(질문 기록은 상태별 개수만). 쓰기 없음, 외부 요청 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT season_year, count(*) FROM season_batting_stats GROUP BY 1 ORDER BY 1" -c "SELECT season_year, count(*) FROM season_pitching_stats GROUP BY 1 ORDER BY 1" -c "SELECT season_year, count(*) FROM games GROUP BY 1 ORDER BY 1" -c "SELECT count(*) FROM players" -c "SELECT status, model, count(*) FROM ask_record_questions GROUP BY 1,2 ORDER BY 1,2"'
  echo "=====DUMP-BEGIN====="
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges -t season_batting_stats -t season_pitching_stats -t standings -t games -t players' | gzip -9 | base64 -w 2000
  echo "=====DUMP-END====="
}
main </dev/null
