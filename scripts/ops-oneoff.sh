#!/usr/bin/env bash
# One-off read-only (KAN-165): PR 180 배포 뒤 확인. warmer 로그, 운영 시즌 목록으로 만든 지시문 질문 속도(웜업 뒤 첫 질문). DB·파일 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  docker compose -f docker-compose.prod.yml logs --no-color --since 20m app 2>&1 | grep -E "LocalModelWarmer|ask-record .* failed" | tail -10
  seasons=$(docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "SELECT string_agg(season_year::text, \",\" ORDER BY season_year) FROM (SELECT DISTINCT season_year FROM standings) s"')
  echo "seasons $seasons"
  docker compose -f docker-compose.prod.yml exec -T -e SEASONS="$seasons" app sh -c 'cd /app && node -e "
    const f=require(\"child_process\").execSync(\"find /app/dist -name sql-prompt.js -path *ask-record*\").toString().trim().split(\"\n\")[0];
    const seasons=process.env.SEASONS.split(\",\").map(Number);
    const system=require(f).buildSqlSystemPrompt(seasons[seasons.length-1],seasons);
    const s=n=>((n||0)/1e9).toFixed(2)+\"s\";
    (async()=>{for(const q of [\"2026 시즌 타점 1위는?\",\"한화 이글스 2026 시즌 승률은?\"]){const t=Date.now();
      try{const r=await fetch(\"http://host.docker.internal:11434/api/chat\",{method:\"POST\",signal:AbortSignal.timeout(60000),headers:{\"content-type\":\"application/json\"},
        body:JSON.stringify({model:process.env.LOCAL_SQL_MODEL_NAME,stream:false,keep_alive:-1,options:{temperature:0,num_ctx:8192},messages:[{role:\"system\",content:system},{role:\"user\",content:q}]})});
        const j=await r.json();console.log(\"chat\",r.status,\"wall\",Date.now()-t+\"ms\",\"load\",s(j.load_duration),\"prompt\",j.prompt_eval_count,s(j.prompt_eval_duration),\"gen\",j.eval_count,s(j.eval_duration));
      }catch(e){console.log(\"chat fail\",Date.now()-t+\"ms\",String(e.cause||e))}}})();
  "'
}
main </dev/null
