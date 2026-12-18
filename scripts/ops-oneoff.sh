#!/usr/bin/env bash
# One-off read-only (KAN-165): 503 원인 확인 5. 운영 지시문으로 깨우기 요청(기본 문맥)과 질문(8192)을 번갈아 보내 재적재·지시문 읽기 시간 측정. DB·파일 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u; ss -ltn | grep 11434 || echo "listener 없음"
  docker compose -f docker-compose.prod.yml exec -T app sh -c 'cd /app && node -e "
    const f=require(\"child_process\").execSync(\"find /app/dist -name sql-prompt.js -path *ask-record*\").toString().trim().split(\"\n\")[0];
    const {buildSqlSystemPrompt}=require(f);
    const system=buildSqlSystemPrompt(2026,[2021,2022,2023,2024,2025,2026]);
    console.log(\"system chars\",system.length);
    const base=\"http://host.docker.internal:11434\",model=process.env.LOCAL_SQL_MODEL_NAME;
    const s=n=>((n||0)/1e9).toFixed(2)+\"s\";
    async function call(label,path,body){const t=Date.now();try{const r=await fetch(base+path,{method:\"POST\",signal:AbortSignal.timeout(90000),headers:{\"content-type\":\"application/json\"},body:JSON.stringify(Object.assign({model,stream:false,keep_alive:-1},body))});const j=await r.json();
      console.log(label,r.status,\"wall\",Date.now()-t+\"ms\",\"load\",s(j.load_duration),\"prompt\",j.prompt_eval_count,s(j.prompt_eval_duration),\"gen\",j.eval_count,s(j.eval_duration));}catch(e){console.log(label,\"fail\",Date.now()-t+\"ms\",String(e.cause||e))}}
    const ask=q=>call(\"chat \"+q.length,\"/api/chat\",{options:{temperature:0,num_ctx:8192},messages:[{role:\"system\",content:system},{role:\"user\",content:q}]});
    const warm=()=>call(\"warm-default\",\"/api/generate\",{});
    (async()=>{await warm();await ask(\"2026 시즌 홈런 1위는 누구야?\");await ask(\"LG 트윈스 2026 시즌 승률은?\");await warm();await ask(\"2026 시즌 도루 1위는?\");})();
  "'
}
main </dev/null
