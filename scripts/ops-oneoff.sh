#!/usr/bin/env bash
# One-off read-only (KAN-165): 기록 질문 503 원인 확인 3. 터널 포트와 맥 Ollama 생성 속도(짧은 고정 프롬프트 3번). DB·파일 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u; ss -ltn | grep 11434 || echo "listener 없음"
  docker compose -f docker-compose.prod.yml exec -T app node -e '
    (async()=>{for(let i=0;i<3;i++){const t=Date.now();
      try{const r=await fetch("http://host.docker.internal:11434/api/generate",{method:"POST",signal:AbortSignal.timeout(60000),
        headers:{"content-type":"application/json"},
        body:JSON.stringify({model:process.env.LOCAL_SQL_MODEL_NAME,stream:false,keep_alive:-1,options:{temperature:0,num_predict:80},
          prompt:"Write a PostgreSQL query that lists the top 5 players by home_runs from season_batting_stats for season_year 2026. Answer with SQL only."})});
        const j=await r.json();const s=n=>(n/1e9).toFixed(2)+"s";
        console.log(i,"status",r.status,"wall",Date.now()-t+"ms","load",s(j.load_duration||0),"prompt",j.prompt_eval_count,s(j.prompt_eval_duration||0),"gen",j.eval_count,s(j.eval_duration||0),"tok/s",(j.eval_count/(j.eval_duration/1e9)).toFixed(1));
      }catch(e){console.log(i,"fail",Date.now()-t+"ms",String(e.cause||e))}}})()'
}
main </dev/null
