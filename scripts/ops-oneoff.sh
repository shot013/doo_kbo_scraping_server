#!/usr/bin/env bash
# One-off read-only (KAN-176): 배포 뒤 운영 GET /players/:id 의 seasonYear·월별 배열 확인(타자 레이예스, 투수 네일·조동욱, 기록 없는 선수 확인). 쓰기 없음.
main() {
  cd ~/doo_kbo_scraping_server
  date -u
  git log --oneline -1
  docker compose -f docker-compose.prod.yml exec -T app node -e '
    const ids = [54529, 54640, 54768];
    (async () => {
      for (const id of ids) {
        const res = await fetch(`http://localhost:3651/players/${id}`);
        const body = await res.json();
        console.log(`## ${id} ${res.status} ${body.name} ${body.position} seasonYear=${body.seasonYear} statLines=${JSON.stringify(body.statLines.slice(0, 2))}`);
        console.log(" monthlyBattingStats=" + JSON.stringify(body.monthlyBattingStats));
        console.log(" monthlyPitchingStats=" + JSON.stringify(body.monthlyPitchingStats));
      }
      const res = await fetch("http://localhost:3651/players/54529?seasonYear=2027");
      const body = await res.json();
      console.log(`## 54529 seasonYear=2027 ${res.status} seasonYear=${body.seasonYear} batting=${JSON.stringify(body.monthlyBattingStats)} pitching=${JSON.stringify(body.monthlyPitchingStats)}`);
    })().catch((e) => { console.error(e.message); process.exit(1); });
  '
}
main </dev/null
