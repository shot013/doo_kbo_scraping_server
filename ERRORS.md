# ERRORS.md

반복되거나 원인 파악에 시간이 걸렸던 에러/장애를 기록하는 문서입니다.
같은 문제를 다시 겪을 때 검색해서 바로 해결하는 것이 목적입니다.

작성 규칙:
- 사소하거나 한 번에 해결된 오타/타입 에러는 기록하지 않습니다.
- 재발 가능성이 있거나, 원인이 코드만 봐서는 바로 안 보이는 경우에 기록합니다.
- 아래 항목을 포함합니다: 증상 → 원인 → 해결 방법 → (선택) 재발 방지.

## 템플릿

```
### [YYYY-MM-DD] 에러 제목

**증상**: 무엇이 어떻게 실패했는지 (에러 메시지, 재현 조건)

**원인**: 근본 원인

**해결**: 실제로 어떻게 고쳤는지

**재발 방지**: (선택) 린트 규칙 추가, 테스트 추가 등
```

---

### [2026-11-28] 일찍 끝난 포스트시즌 시리즈의 남은 경기가 계속 예정 상태로 남음

**증상**: 한국시리즈가 5차전에서 끝났는데 저장된 6·7차전(`20261110SSKT0`, `20261111SSKT0`)이 날짜가 지난 뒤에도 `SCHEDULED`로 남아, 앱 일정에 열리지 않은 경기가 예정 경기로 보였다.

**원인**: KBO `GetScheduleList`는 시리즈가 끝나면 열리지 않은 남은 경기를 목록에서 뺀다(행을 취소로 바꿔 남기지 않는다). `/scrape/games`는 받은 행을 upsert만 하므로 이미 저장된 그 경기를 다시 건드리지 않는다. 네이버 일정에서도 그 경기는 빠진다.

**해결**: `ScrapeService.scrapeGames`가 저장 뒤, 이번에 받은 달의 저장된 포스트시즌 경기 중 날짜가 지났는데 예정 상태이고 목록에 없는 경기를 `CANCELLED`로 바꾼다. 포스트시즌 경기를 하나도 받지 못한 달은 목록이 비정상일 수 있어 건드리지 않는다. KBO가 아직 목록에 남겨 둔 동안은 `GameScraper`가 네이버 일정에 없는지로 같은 판정을 한다.

**재발 방지**: KBO 목록에서 행이 사라지는 경우가 있으므로, 저장된 데이터의 상태를 KBO 행 기준 upsert만으로 갱신한다고 가정하지 않는다. 확인은 운영 DB의 `games`와 KBO `GetScheduleList` 응답(`srIdList=3,4,5,7`)을 같은 달로 비교한다(이 환경에서는 KBO 사이트가 막혀 있어 운영 서버에서 확인한다).

### [2026-11-28] SSH로 흘려보낸 배포 스크립트가 DB 백업 직후 성공(exit 0)으로 끝남

**증상**: `ssh ... 'bash -s' < scripts/deploy.sh`로 실행하면 "DB 백업"까지만 출력되고 빌드·마이그레이션·재기동 없이 종료 코드 0으로 끝난다. 워크플로는 성공으로 보인다. `scripts/server-status.sh`도 DB 조회 섹션 뒤의 로그·메모리 출력이 없었다. 서버에서 파일로 직접 실행하면 정상이다.

**원인**: `bash -s`는 stdin에서 스크립트를 한 줄씩 읽으며 실행한다. 그 사이 stdin을 읽는 명령(`docker compose exec -T`, `docker compose run`)이 남은 스크립트를 입력으로 삼켜, bash가 다음 줄을 읽을 때 EOF를 만나 마지막 명령의 종료 코드(0)로 끝난다.

**해결**: 스크립트 전체를 `main() { ... }`로 감싸고 마지막 줄에서 `main "$@" </dev/null`로 실행한다. bash가 함수 정의를 끝까지 읽은 뒤에 실행하고, 안의 docker 명령은 stdin으로 `/dev/null`을 받는다.

**재발 방지**: SSH stdin으로 실행하는 스크립트는 같은 구조를 유지한다. 바꾼 뒤에는 stdin을 읽는 가짜 `docker`(`cat >/dev/null`)를 PATH에 두고 `bash -s < script`로 끝까지 실행되는지 확인한다.

### [2026-11-17] 네이버 스포츠 API 요청이 전부 timeout (브라우저에서는 200)

**증상**: `naver-box-score`/`naver-play-by-play`가 `The operation was aborted due to timeout`으로 실패하고, `/scrape/games`의 네이버 보정도 warn만 남기고 건너뛴다. 같은 주소가 브라우저에서는 200이다. curl로 보면 TLS 연결은 바로 끝나는데 응답이 오지 않는다(EC2에서 `Connection reset by peer`로 보인 날도 있었다).

**원인**: 네이버가 브라우저가 아닌 클라이언트의 요청에 응답하지 않는다. `Referer`/`Origin`/`sec-ch-ua` 등 브라우저의 요청 헤더를 전부 붙여도, HTTP/2로 보내도 같았다. 헤드리스 Chromium도 User-Agent에 `HeadlessChrome`이 있으면 `ERR_CONNECTION_RESET`으로 끊긴다. 문자중계(`/relay`)는 브라우저에서도 주소를 직접 열면 응답이 없고, 네이버 페이지 안의 `fetch`로만 응답한다.

**해결**: `scrapers/naver-browser.client.ts`의 `NaverBrowserClient`가 헤드리스 Chromium으로 `m.sports.naver.com/robots.txt`를 연 뒤 그 페이지 안에서 `fetch`로 호출한다. User-Agent의 `HeadlessChrome`은 `Chrome`으로 바꾼다. Docker 이미지에 Chromium을 넣고 `CHROMIUM_PATH`로 경로를 넘긴다.

**재발 방지**: 다시 실패하면 (1) 브라우저에서 같은 주소가 200인지, (2) 앱 컨테이너에서 `chromium --version`이 실행되는지, (3) `.env`에 빈 `CHROMIUM_PATH=`가 있어 이미지 설정을 덮어쓰지 않는지 순서로 확인한다. curl이나 `fetch`로는 로컬과 EC2 모두 응답이 없으므로 확인 수단으로 쓰지 않는다.

### [2026-11-06] 포스트시즌 경기의 박스스코어·타석 데이터가 전혀 저장되지 않음

**증상**: 포스트시즌 경기의 `game_stats`/`plate_appearances`가 0건. `scrape_source_health`에는 `naver-box-score`/`naver-play-by-play`가 `The operation was aborted due to timeout`(11/03~04)으로 실패. 경기 중 실시간 스코어도 갱신되지 않음.

**원인**: 네이버 gameId는 포스트시즌일 때 앞 4자리 연도 자리를 시리즈 SR_ID ×4(WC `4444`, 준PO `3333`, PO `5555`, KS `7777`)로 바꾼다(`20261104SSKT0` → `77771104SSKT02026`). 코드는 정규시즌 규칙(연도 뒤에 붙이기)만 써서 404가 났다. 11/03~04에는 네이버 장애로 timeout이 먼저 나서 404가 가려졌다.

**해결**: `scrapers/naver-game-id.ts`의 `toNaverGameId(gameId, series)`/`fromNaverGameId()`로 변환을 모았다. 박스스코어·문자중계·실시간 스코어 보정이 모두 이 함수를 쓴다.

**재발 방지**: 네이버 요청이 실패하면 `GET /schedule/games?fromDate=..&toDate=..&categoryId=kbo`로 실제 gameId부터 확인한다. 이 주소는 브라우저에서 열어야 한다(curl/`fetch`로는 응답이 없다, 2026-11-17 항목 참고).

### [2026-11-03] `format-on-save` 훅이 아무 파일도 포맷하지 않음

**증상**: Claude Code로 `.ts` 파일을 수정해도 prettier가 적용되지 않고, 포맷 위반이 `npm run format:check`/lint 단계에서야 드러남. 훅 자체는 에러 없이 끝남.

**원인**: 훅이 `command -v prettier`로 prettier를 찾았는데, prettier는 devDependency라 `node_modules/.bin`에만 있고 전역 PATH에는 없다. 찾지 못하면 `exit 0`으로 조용히 빠져나가도록 작성돼 있었다.

**해결**: `$CLAUDE_PROJECT_DIR/node_modules/.bin/prettier`를 직접 실행하고, PATH 확인은 shim이 필요로 하는 `node`에 대해서만 한다.

**재발 방지**: 훅을 추가·수정하면 JSON 입력을 직접 만들어 넣어 실제 동작(차단/포맷 결과)을 확인한다. fail-open 훅은 실패해도 아무 신호가 없다.

### [2026-08-23] `/records/batters`, `/records/pitchers`의 `playerId`가 특정 선수만 null

**증상**: `/records/batters`, `/records/pitchers` 응답 중 일부 항목의 `playerId`가 `null`로 내려옴 (예: LT 황성빈).

**원인**: `records.service.ts`는 `teamCode + playerName` 키로 `players` 테이블(로스터 스크래핑 결과, `roster.scraper.ts`)에서 `playerId`를 찾는다. 시즌 기록(`season-stats`)에는 해당 선수가 팀 소속으로 집계되지만, KBO 공식 로스터 검색 페이지(`Player/Search.aspx`, `ROSTER_SOURCE_URL`)에는 그 선수가 없는 경우가 있다 (상무/군 복무 등으로 1군 로스터 검색에서 빠지는 사례로 추정). 매칭 로직이나 스크래퍼 버그가 아니라 KBO 소스 데이터 자체의 결손이며, `records.service.ts`의 `?? null` 폴백은 설계대로 동작한 것.

**확인 방법**: 운영 서버 API를 직접 호출해 null 비율을 확인(타자 30명 중 1명만 null, 투수는 0명)한 뒤, `roster.scraper.ts`와 동일한 폼 제출 로직으로 KBO `Player/Search.aspx`를 LT 팀으로 직접 조회해 5페이지(100명) 전체에 해당 선수가 없음을 재현 — 스크래퍼 파싱 문제가 아니라 소스 페이지 자체의 누락임을 확인.

**해결**: 코드 수정 없음. 정상적으로 발생 가능한 케이스(로스터 미등록 선수)로 판단.

**재발 방지**: `playerId: null`은 "로스터 검색에 없는 선수"에 대한 정상 폴백이다. 이 케이스가 잦아지면 로스터 소스를 보강하거나(예: 말소/군복무 선수 별도 매핑) 프론트에서 null을 별도 처리하는 방안을 검토.

### [2026-12-02] 상대 타자별 삼진율·상대 투수별 안타율이 공식 기록보다 낮음

**증상**: `GET /players/:id`의 `vsBatterStats` 삼진 수가 KBO 공식 탈삼진보다 적음(2026 정규시즌 전체 9.6%, 라일리 162→132). `vsPitcherStats`도 번트안타를 친 타석이 빠짐.

**원인**: `play-by-play.scraper.ts`의 `classifyResultText`가 "삼진"·"1루타"·"내야안타" 글자만 봄. 네이버 문자중계는 낫아웃 삼진을 "포수 스트라이크 낫 아웃 (포수 태그아웃)"처럼, 번트안타를 "3루수 앞 번트안타"처럼 써서 각각 일반 아웃(1,062건), 미분류(101건)로 저장됨. 경기·투수별로 `plate_appearances`와 `game_stats`(박스스코어)를 맞대어 찾음.

**해결**: 두 문구를 분류에 추가하고, 저장된 행은 마이그레이션 `ReclassifyBuntHitsAndDroppedThirdStrikes1789400000000`로 `result_text` 기준 재분류 (KAN-131).

**재발 방지**: 분류 규칙을 바꾸면 운영에서 `result='OTHER_OUT' AND NOT is_at_bat` 문구 목록과 경기·투수별 삼진 대조(박스스코어)를 확인한다.
