#!/usr/bin/env bash
# One-off read-only (KAN-165): 없는 열 오류 때 다시 묻기 문구 비교(지금 문구 vs 열이 있는 표를 알려 주는 문구). 맥 모델만 부름, DB·파일 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  seasons=$(docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none -c default_transaction_read_only=on' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "SELECT DISTINCT season_year FROM standings ORDER BY 1"' | paste -sd, -)
  docker compose -f docker-compose.prod.yml exec -T -e SEASONS="$seasons" app sh -c 'cd /app && cat > /tmp/repair-test.js && node /tmp/repair-test.js; rm -f /tmp/repair-test.js' <<'JS'
const f = require('child_process').execSync('find /app/dist -name sql-prompt.js -path "*ask-record*"').toString().trim().split('\n')[0];
const { buildSqlSystemPrompt, buildRepairRequest } = require(f);
const seasons = process.env.SEASONS.split(',').map(Number);
const system = buildSqlSystemPrompt(seasons[seasons.length - 1], seasons);
const err = 'sql column "batting_average" does not exist';
const hint = buildRepairRequest(err) + '\nbatting_average 열은 season_batting_stats, standings 표에 있다. players 표에는 없다. 선수 기록 표의 선수 이름 열은 player_name이다.';
const cases = [['김도영 타율 알려줘', '김도영'], ['오스틴 타율 몇이야?', '오스틴']];
(async () => {
  for (const [q, name] of cases) {
    const prev = "```sql\nSELECT name, team_name, batting_average FROM players WHERE name = '" + name + "'\n```";
    for (const [label, repair] of [['now', buildRepairRequest(err)], ['hint', hint]]) {
      const t = Date.now();
      const r = await fetch('http://host.docker.internal:11434/api/chat', { method: 'POST', signal: AbortSignal.timeout(60000), headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: process.env.LOCAL_SQL_MODEL_NAME, stream: false, keep_alive: -1, options: { temperature: 0, num_ctx: 8192 },
          messages: [{ role: 'system', content: system }, { role: 'user', content: q }, { role: 'assistant', content: prev }, { role: 'user', content: repair }] }) });
      const j = await r.json();
      console.log('##', q, label, (Date.now() - t) + 'ms', JSON.stringify(j.message && j.message.content));
    }
  }
})();
JS
}
main </dev/null
