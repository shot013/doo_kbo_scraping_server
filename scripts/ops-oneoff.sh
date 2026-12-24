#!/usr/bin/env bash
# One-off read-only (시즌 전체 타석 재수집 시간 추정): 백필 이력, 경기당 문자중계 소요 시간, 경기·이닝·타석 수. 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on -c timezone=Asia/Seoul' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"' <<'SQL'
SELECT 'NOW', to_char(now(),'YYYY-MM-DD HH24:MI');
SELECT 'BACKFILL', source_name, status, to_char(scraped_at,'MM-DD HH24:MI'), duration_ms, items_scraped, left(error_message,120) FROM scrape_source_health WHERE source_name LIKE '%backfill%' ORDER BY scraped_at;
SELECT 'GAMES', season_year, series, status, count(*) FROM games GROUP BY 2,3,4 ORDER BY 2,3,4;
SELECT 'PA', season_year, count(*), count(DISTINCT game_id), min(created_at)::date, max(created_at)::date FROM plate_appearances GROUP BY 2;
SELECT 'EVENTS', season_year, count(*), count(DISTINCT game_id) FROM game_events GROUP BY 2;
SELECT 'LINES', count(DISTINCT game_id) FROM game_line_scores;
SELECT 'INN', mi, count(*) FROM (SELECT game_id, max(inning) mi FROM plate_appearances GROUP BY 1) t GROUP BY 2 ORDER BY 2;
SELECT 'PBP', to_char(date_trunc('month',scraped_at),'YYYY-MM'), status, count(*), round(avg(duration_ms)), percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_ms), percentile_cont(0.9) WITHIN GROUP (ORDER BY duration_ms), min(duration_ms), max(duration_ms), round(avg(items_scraped)) FROM scrape_source_health WHERE source_name='naver-play-by-play' GROUP BY 2,3 ORDER BY 2,3;
SELECT 'PBPDAY', scraped_at::date, status, count(*), round(avg(duration_ms)), min(duration_ms), max(duration_ms) FROM scrape_source_health WHERE source_name='naver-play-by-play' AND scraped_at >= '2026-11-10' GROUP BY 2,3 ORDER BY 2,3;
SELECT 'PBPRECENT', to_char(scraped_at,'MM-DD HH24:MI:SS'), right(target_url,28), status, duration_ms, items_scraped, left(error_message,80) FROM scrape_source_health WHERE source_name='naver-play-by-play' ORDER BY scraped_at DESC LIMIT 25;
SELECT 'BOX', to_char(date_trunc('month',scraped_at),'YYYY-MM'), status, count(*), round(avg(duration_ms)), percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_ms) FROM scrape_source_health WHERE source_name='naver-box-score' GROUP BY 2,3 ORDER BY 2,3;
SELECT 'LINESAVE', date_trunc('hour',updated_at), count(DISTINCT game_id), min(updated_at), max(updated_at) FROM game_line_scores GROUP BY 2 ORDER BY 2;
SELECT 'EVSAVE', to_char(date_trunc('hour',c),'MM-DD HH24'), count(*), min(c), max(c) FROM (SELECT game_id, max(created_at) c FROM game_events GROUP BY 1) t GROUP BY 2 ORDER BY 2;
SELECT 'EVGAP', count(*), round(avg(g)::numeric,2), percentile_cont(0.5) WITHIN GROUP (ORDER BY g), percentile_cont(0.9) WITHIN GROUP (ORDER BY g), max(g) FROM (SELECT extract(epoch FROM c - lag(c) OVER (ORDER BY c)) g FROM (SELECT game_id, max(created_at) c FROM game_events GROUP BY 1) t) u WHERE g < 120;
SQL
  free -m; ps -eo rss,comm --sort=-rss | head -5; ls -l ~/backfill_*.json 2>/dev/null; head -c 300 ~/backfill_*.json 2>/dev/null
}
main
