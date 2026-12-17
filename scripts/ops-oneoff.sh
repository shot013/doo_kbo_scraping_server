#!/usr/bin/env bash
# One-off (KAN-165): 내가 띄운 비교 시험(sqlcoder가 채팅 형식을 못 받아 매번 60초 시간 초과)을 멈추고
# qwen2.5-coder:7b만 다시 돌려 결과 JSON을 남긴다. DB는 읽기 전용 역할, 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  docker compose -f docker-compose.prod.yml exec -T app sh -c 'pkill -f "eval/ask-record/src/run.js" && echo stopped || echo "not running"'
  sleep 3
  setsid nohup docker compose -f docker-compose.prod.yml exec -T app sh -c 'cd /tmp/eval && DB_HOST=postgres DB_USERNAME=ask_record_reader DB_PASSWORD="$ASK_RECORD_DB_PASSWORD" OLLAMA_BASE_URL=http://host.docker.internal:11434 NODE_PATH=/app/node_modules timeout 1500 node eval/ask-record/src/run.js --models ollama:qwen2.5-coder:7b --label 20261217-qwen7b' >~/eval_qwen7b.log 2>&1 </dev/null &
  sleep 30
  tail -3 ~/eval_qwen7b.log
}
main </dev/null
