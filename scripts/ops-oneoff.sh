#!/usr/bin/env bash
# One-off read-only (KAN-165): 503 원인 확인 4. num_ctx 8192와 기본값을 번갈아 보내 Ollama가 모델을 다시 올리는지(load) 측정. DB·파일 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u; ss -ltn | grep 11434 || echo "listener 없음"
  docker compose -f docker-compose.prod.yml exec -T app node -e '
    (async()=>{const ctxs=[8192,8192,null,8192,null];for(let i=0;i<ctxs.length;i++){const o={temperature:0,num_predict:20};if(ctxs[i])o.num_ctx=ctxs[i];const t=Date.now();
      try{const r=await fetch("http://host.docker.internal:11434/api/generate",{method:"POST",signal:AbortSignal.timeout(60000),
        headers:{"content-type":"application/json"},
        body:JSON.stringify({model:process.env.LOCAL_SQL_MODEL_NAME,stream:false,keep_alive:-1,options:o,
          prompt:"Write a PostgreSQL query that lists the top 5 players by home_runs from season_batting_stats for season_year 2026. Answer with SQL only."})});
        const j=await r.json();const s=n=>(n/1e9).toFixed(2)+"s";
        console.log(i,"ctx",ctxs[i]||"default","status",r.status,"wall",Date.now()-t+"ms","load",s(j.load_duration||0),"prompt",j.prompt_eval_count,s(j.prompt_eval_duration||0),"gen",j.eval_count,s(j.eval_duration||0),"tok/s",(j.eval_count/(j.eval_duration/1e9)).toFixed(1));
      }catch(e){console.log(i,"fail",Date.now()-t+"ms",String(e.cause||e))}}})()'
}
main </dev/null
