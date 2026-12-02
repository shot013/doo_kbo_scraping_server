# doo_kbo_scraping_server

> KBO 공식 사이트와 네이버 스포츠에서 경기·순위·선수 기록을 주기적으로 스크래핑해 KBO 앱 [직관](https://github.com/shot013/doo_kbo_app)에 JSON API로 제공하는 Nest.js 서버

## 화면

이 서버의 API로 그리는 Flutter 앱 [직관(doo_kbo_app)](https://github.com/shot013/doo_kbo_app)의 실제 화면입니다 (2026-11-05, 2026 시즌 종료 시점 데이터). 각 화면 아래에 그 화면이 호출하는 API를 적었습니다.

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/images/app-home.png" width="200" alt="HOME 화면" /></td>
    <td align="center" width="25%"><img src="docs/images/app-standings.png" width="200" alt="순위 화면" /></td>
    <td align="center" width="25%"><img src="docs/images/app-teams.png" width="200" alt="팀 화면" /></td>
    <td align="center" width="25%"><img src="docs/images/app-player-detail.png" width="200" alt="선수 상세 화면" /></td>
  </tr>
  <tr>
    <td align="center"><b>HOME</b><br />오늘의 경기 · 최근 경기 결과<br /><code>GET /games</code><br /><code>GET /game-results/recent</code></td>
    <td align="center"><b>순위</b><br />정규시즌 순위표<br /><code>GET /standings</code></td>
    <td align="center"><b>팀</b><br />순위 + 팀 타율·평균자책·득점·실점<br /><code>GET /teams</code></td>
    <td align="center"><b>선수 상세</b><br />구단별 피안타율 · 상대 타자별 삼진율<br /><code>GET /players/:id</code></td>
  </tr>
</table>

## 사용 기술

| 영역 | 기술 |
| --- | --- |
| 런타임 · 프레임워크 | Node.js 20, TypeScript 5, Nest.js 11 (Express) |
| DB · ORM | PostgreSQL 16, TypeORM 1 (스키마는 마이그레이션으로만 변경) |
| 스크래핑 | KBO 공식 사이트의 내부 API·페이지는 `fetch`로 직접 호출하고 Cheerio로 HTML 파싱. 네이버 스포츠 API는 브라우저가 아닌 클라이언트에 응답하지 않아 헤드리스 Chromium(`puppeteer-core`) 안에서 호출. 요청마다 15초 타임아웃, 요청 사이 딜레이 |
| 스케줄링 | `@nestjs/schedule` — KST 기준 cron, 경기 시간대에는 매시 정각에 경기 상태 갱신 |
| 캐시 | `@nestjs/cache-manager` 인메모리 캐시 (순위·팀·기록·경기 요약 조회, `CACHE_TTL_MS` 기본 5분) |
| 모니터링 | Sentry (`@sentry/nestjs`), 스크랩 소스별 성공/실패·소요시간을 `scrape-source-health` 테이블에 기록 |
| 코드 품질 | ESLint 9 (`typescript-eslint` `recommendedTypeChecked`, 경고 0개), Prettier, Jest 30 |
| CI | GitHub Actions — `main`으로의 릴리스 PR과 `main` push에서 `format:check` → `lint:check` → `test` (`develop`으로의 기능 PR에서는 돌지 않음) |
| 배포 | Docker 멀티 스테이지 빌드 + docker compose (앱 · Postgres · 마이그레이션 러너), AWS EC2 |
| AI 개발 환경 | Claude Code + 공용 하네스 [doo_kbo_harness_kit](https://github.com/shot013/doo_kbo_harness_kit) |

## 아키텍처

스케줄러가 외부 소스를 스크래핑해 Postgres에 저장하고, 앱은 저장된 데이터만 조회합니다. 앱 요청이 외부 사이트로 바로 나가지 않습니다.

```mermaid
flowchart LR
  subgraph SRC["외부 데이터 소스"]
    KBO["KBO 공식 사이트<br/>일정·결과 · 순위 · 로스터<br/>시즌 기록 · 경기 프리뷰"]
    NAVER["네이버 스포츠 API<br/>박스스코어 · 문자중계<br/>실시간 스코어 · 선발투수"]
  end

  subgraph EC2["AWS EC2 — docker compose"]
    subgraph NEST["Nest.js 서버 :3651"]
      SCHED["ScrapeScheduler<br/>KST cron · 경기 시간대 매시 폴링"]
      SCRAPE["scrape 모듈<br/>ScrapeService → Scraper<br/>15초 타임아웃 · 요청 간 딜레이"]
      CTRL["Controller<br/>순위·팀·기록 응답은 인메모리 캐시"]
      DOMAIN["도메인 모듈<br/>game · game-stats · standings · players<br/>plate-appearances · season-stats · game-preview<br/>game-events · game-line-scores"]
      COMBO["조합 모듈<br/>teams · records · game-results<br/>game-summaries"]
      HEALTH["scrape-source-health<br/>소스별 성공/실패 · 소요시간"]
    end
    PG[("PostgreSQL 16")]
  end

  APP["직관 앱 (Flutter)"]
  OPS["운영자<br/>POST /scrape/* 수동 실행 · 백필"]
  SENTRY["Sentry"]

  SCHED --> SCRAPE
  OPS --> SCRAPE
  SCRAPE -- "HTTP · Cheerio" --> KBO
  SCRAPE -- "헤드리스 Chromium · JSON" --> NAVER
  SCRAPE -- "upsertMany" --> DOMAIN
  SCRAPE -- "log()" --> HEALTH
  APP -- "GET /games · /standings · /teams · /players …" --> CTRL
  CTRL --> DOMAIN
  CTRL --> COMBO
  COMBO -- "exports된 Service" --> DOMAIN
  DOMAIN --> PG
  HEALTH --> PG
  NEST -.->|"예외"| SENTRY
```

각 모듈은 `domain` / `infrastructure` / `application` 세 계층으로 나뉩니다. `domain`은 Nest와 TypeORM을 모르는 순수 TypeScript이고, `infrastructure`가 `domain`의 repository 인터페이스를 구현합니다. 다른 모듈의 service만 조합하는 `teams`·`records`·`game-results`·`game-summaries`는 `application`만 둡니다.

```mermaid
flowchart LR
  C["Controller<br/>application/"] --> S["Service<br/>application/<br/>null → NotFoundException"]
  S --> R["Repository 인터페이스 + Symbol 토큰<br/>domain/repositories/"]
  I["RepositoryImpl<br/>infrastructure/repositories/<br/>toDomain · toOrm"] -.->|"구현"| R
  I --> O["ORM 엔티티<br/>infrastructure/orm/"]
  O --> DB[("PostgreSQL")]
```

```
src/
  main.ts / instrument.ts   # 부트스트랩, 앱 로드 전 Sentry 초기화
  app.module.ts             # 모듈 등록만
  common/                   # database 설정, pagination, kbo(팀 코드 표)
  database/                 # TypeORM CLI용 DataSource, migrations/
  modules/
    game/  game-stats/  standings/  players/  plate-appearances/
    season-stats/  game-preview/  scrape-source-health/
    game-events/  game-line-scores/
                            # domain / infrastructure / application 3계층
    admin-auth/  admin-metrics/  server-metrics/  db-metrics/  app-metrics/
                            # 관리자 로그인 · /admin 조회 API · 요청 지표 · DB 쿼리 지표 · 앱 지표 수집
    teams/  records/  game-results/  game-summaries/
                            # application만 (다른 모듈 service 조합)
    scrape/                 # 스크래퍼 + 스케줄러, 결과를 각 모듈 service로 저장
    example/                # 새 모듈을 만들 때 복사하는 템플릿 (인메모리)
```

CloudFront와 관리자 웹을 포함한 전체 구성, 지표 수집·관리자 조회 흐름, 배포 흐름은 [docs/STRUCTURE.md](docs/STRUCTURE.md)에 있습니다. API별 호출 경로는 아래 [API 호출 플로우](#api-호출-플로우), 새 모듈 추가 절차는 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)에 있습니다.

## Claude Code로 개발하는 방식

이 저장소의 코드는 Claude Code가 규칙·스킬·훅·서브에이전트를 따라 작성합니다. 여러 저장소가 공유하는 규칙은 [doo_kbo_harness_kit](https://github.com/shot013/doo_kbo_harness_kit)(`KIT_RULES.md`)에 두고, 이 서버는 그 복사본(`.claude/rules/kit-rules.md`, 키트가 바뀌면 동기화 PR로 갱신) 위에 `CLAUDE.md`와 `.claude/`로 서버 고유 규칙만 얹습니다.

```mermaid
flowchart TD
  START(["세션 시작"]) --> KIT["① 키트 공통 규칙<br/>.claude/rules/kit-rules.md<br/>PR base · 작업 맥락 · 커밋 전 검증"]
  KIT --> PROJ["② 서버 규칙<br/>CLAUDE.md · .claude/rules/*<br/>계층 import 방향 · DI · 스크래핑 예의"]
  PROJ --> ASK["개발 요청"]
  ASK --> CTX["MEMORY.md · ERRORS.md<br/>필요한 섹션만 grep"]
  CTX --> BRANCH["develop에서 작업 브랜치 생성<br/>feature/ · fix/ · chore/ · docs/"]
  BRANCH --> KIND{"새 모듈·테이블이 필요한가?"}
  KIND -- "예" --> ADD["/add-feature 스킬<br/>example 복사 → domain → infrastructure<br/>→ application → app.module 등록 → 마이그레이션"]
  KIND -- "아니오" --> EDIT["코드 수정"]
  ADD --> EDIT
  EDIT -.->|"수정 전 훅"| GUARD_EDIT["block-generated-edit · guard-edit<br/>dist/ 수정 · develop/main에서 편집<br/>· 병합된 마이그레이션 수정 차단"]
  EDIT -.->|"수정 후 훅"| FORMAT["format-on-save<br/>prettier 자동 적용"]
  EDIT --> API{"엔드포인트·스케줄이 바뀌었나?"}
  API -- "예" --> DOCS["/api-docs-sync 스킬<br/>README API 목록 · 호출 플로우 갱신"]
  API -- "아니오" --> REVIEW
  DOCS --> REVIEW["nest-reviewer 서브에이전트<br/>src/ 변경 PR마다 규칙표(C·T·S·R)로 판정<br/>차단 0건이 될 때까지 수정"]
  REVIEW --> VERIFY["/verify 스킬<br/>format:check → lint:check → test"]
  VERIFY --> COMMIT["커밋 · push<br/>사용자가 요청했을 때만"]
  COMMIT -.->|"git 명령 전 훅"| GUARD_GIT["guard-git<br/>브랜치명 · Conventional Commits<br/>· main 직접 push 차단"]
  COMMIT --> CONFLICT["develop과 충돌 확인<br/>git fetch · git merge-tree"]
  CONFLICT --> PR["PR 생성<br/>base = develop · PR 템플릿 체크리스트"]
  PR --> REVIEW["nest-reviewer 검토 후 develop에 스쿼시 머지<br/>(develop PR에는 CI 없음)"]
  REVIEW -.->|"릴리스 PR develop → main"| CI["GitHub Actions CI<br/>format:check → lint:check → test"]
```

### 예시: 선수 상세 페이지의 "상대 타자별 삼진율" 기능

위 [화면](#화면) 4번째 캡처의 "상대 타자별 삼진율"을 이 흐름으로 만들면 아래 순서가 됩니다. 결과물은 `plate-appearances` 모듈, `play-by-play` 스크래퍼, `GET /players/:id`의 `vsBatterStats` 필드입니다.

| 단계 | 동작하는 것 | 이 기능에서 하는 일 |
| --- | --- | --- |
| 요청 | — | "선수 상세 페이지에 투수가 상대한 타자별 삼진율을 보여줄 데이터를 만들어줘" |
| 맥락 확인 | `kit-rules.md` 작업 맥락 → `MEMORY.md` | "실시간 경기 데이터는 네이버 스포츠" 결정 섹션만 읽고, 타석 데이터 소스로 네이버 문자중계 API를 고름 |
| 브랜치 | `guard-edit` 훅, `guard-git` 훅 | `develop`에서 바로 고치려 하면 차단 → `feature/batter-pitcher-matchup-stats` 생성, 브랜치명 규약 검사 |
| 새 모듈 | `/add-feature` 스킬, `.claude/rules/architecture.md` | `example`을 복사해 `plate-appearances` 모듈 생성: 도메인 엔티티, `PLATE_APPEARANCE_REPOSITORY` 토큰, `*.orm-entity.ts`, `toDomain`/`toOrm` 구현체, `app.module.ts` 등록, 마이그레이션 생성 |
| 스크래퍼 | `CLAUDE.md` 공통 규칙 (스크래핑 예의) | `play-by-play.scraper.ts`가 15초 타임아웃(`scrape-request.ts`)을 쓰고 이닝 요청 사이에 딜레이를 둠, 스케줄러에 등록 |
| 모듈 조합 | `.claude/rules/architecture.md` (다른 모듈은 exports된 service로) | `players`가 `PlateAppearanceService`를 주입받아 `GET /players/:id`에 `vsBatterStats`를 붙임 — 다른 모듈의 repository 토큰은 쓰지 않음 |
| 편집 중 | `format-on-save`, `guard-edit` 훅 | 저장할 때마다 prettier 적용, 이미 병합된 마이그레이션은 수정 차단 |
| API 문서 | `/api-docs-sync` 스킬 | README `GET /players/:id` 설명에 `vsBatterStats`, `## API 목록`에 `/scrape/play-by-play`와 실행 시각 추가 |
| 리뷰 | `nest-reviewer` 서브에이전트 | 규칙표로 diff를 판정: 모듈 공개 면(S-02), 스크래퍼 타임아웃·딜레이(R-01·R-02), 파서 픽스처 테스트(R-04), 마이그레이션 `down()`(S-10) 등. 차단 0건이 될 때까지 고침 |
| 검증 | `/verify` 스킬 | `format:check` → `lint:check` → `test` |
| 커밋 | `guard-git` 훅, `.claude/rules/git-workflow.md` | `feat(plate-appearances): ...` — scope는 모듈 디렉터리명 |
| PR | `kit-rules.md` git, PR 템플릿 | `git merge-tree`로 `develop`과 충돌이 없는지 확인 → base `develop`으로 PR, "README API 목록 업데이트" 체크, 리뷰 결과 블록을 "리뷰" 절에 붙임 |

### 규칙을 어디에 두는가

매 턴 컨텍스트에 들어가는 규칙은 최소로 두고, 기계적으로 판정할 수 있는 것은 훅으로, 특정 작업에서만 필요한 절차는 스킬로 내립니다.

| 층 | 위치 | 언제 동작하나 | 이 저장소에서 하는 일 |
| --- | --- | --- | --- |
| 규칙 | 키트 공통 규칙 `.claude/rules/kit-rules.md` → `CLAUDE.md` → `.claude/rules/*` | 항상 (매 턴) | 계층 import 방향, DI·repository 배치, 예외 변환 위치, 스크래핑 예의, PR·충돌 확인 |
| 훅 | `.claude/hooks/*` (`.claude/settings.json`에 등록) | 도구 호출 때 자동 | 생성 파일·병합된 마이그레이션 보호, 자동 포맷, git 규약 강제 |
| 스킬 | `.claude/skills/*` | 관련 작업일 때 | `/add-feature`, `/api-docs-sync`, `/verify` |
| 서브에이전트 | `.claude/agents/nest-reviewer.md` | `src/`를 바꾼 PR을 열기 전마다 | 린터가 못 잡는 아키텍처·스크래퍼 규칙을 규칙 ID·차단/권고로 판정 |

훅·스킬별 자세한 설명은 [docs/CLAUDE_CODE.md](docs/CLAUDE_CODE.md)에 있습니다.

## 서버 구동 방법

### 1. 의존성 설치

```bash
npm install
```

### 2. 환경변수 설정

`.env.example`을 복사해 `.env`를 만들고 필요 시 값을 수정합니다.

```bash
cp .env.example .env
```

| 변수 | 설명 | 기본값 |
| --- | --- | --- |
| `PORT` | 앱이 리스닝할 포트 | `3651` |
| `DB_HOST` | Postgres 호스트 | `localhost` |
| `DB_PORT` | Postgres 포트 | `5432` |
| `DB_USERNAME` | Postgres 사용자 | `postgres` |
| `DB_PASSWORD` | Postgres 비밀번호 | `postgres` |
| `DB_DATABASE` | Postgres 데이터베이스명 | `doo_kbo` |
| `DB_SYNCHRONIZE` | TypeORM synchronize 여부 (운영에서는 `false` 유지) | `false` |
| `DB_LOGGING` | TypeORM 쿼리 로깅 여부 | `false` |
| `CHROMIUM_PATH` | 네이버 스포츠 API 호출에 쓰는 Chromium/Chrome 실행 파일 경로. 로컬에서 네이버를 쓰는 스크래핑(`/scrape/games`의 보정, `/scrape/game-stats`, `/scrape/play-by-play`)을 돌릴 때만 필요 | 없음 (Docker 이미지는 `/usr/bin/chromium`) |

### 3. 로컬 Postgres 실행 (Docker)

```bash
docker compose up -d
```

`docker-compose.yml`은 `.env`의 `DB_USERNAME`/`DB_PASSWORD`/`DB_DATABASE`/`DB_PORT` 값을 사용해 `postgres:16-alpine` 컨테이너를 띄웁니다.

### 4. 마이그레이션 실행

```bash
npm run migration:run
```

스키마 변경 후 마이그레이션 파일을 새로 생성하려면 `npm run migration:generate -- src/database/migrations/<이름>`, 되돌리려면 `npm run migration:revert`를 사용합니다.

### 5. 앱 실행

```bash
npm run start:dev   # watch 모드 (개발용, 권장)
npm run start       # 1회 실행
npm run start:prod  # 빌드 산출물(dist) 실행 (사전에 npm run build 필요)
```

정상 기동되면 `http://localhost:<PORT>`에서 서버가 응답합니다 (`PORT` 미설정 시 `3000`).

### 참고: 테스트/린트

```bash
npm run format:check   # 포맷 체크
npm run lint:check     # 정적 분석 (경고 0개, CI와 동일 — npm run lint는 자동 수정 포함)
npm run test           # 전체 테스트
```

## 배포

프로덕션용 `Dockerfile`/`docker-compose.prod.yml`이 준비되어 있습니다. AWS EC2 프리티어 기준 배포 절차는 [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) 참고.

`main`에 병합되면 GitHub Actions(`.github/workflows/deploy.yaml`)가 CI를 통과한 뒤 `scripts/deploy.sh`로 EC2에 자동 배포합니다(DB 백업 → 빌드 → postgres 설정 반영 → 마이그레이션 → 재기동 → 헬스체크). 필요한 시크릿은 [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md#8-자동-배포-github-actions) 참고. 배포·검증·롤백·문제 해결 절차는 [docs/DEPLOY_RUNBOOK.md](./docs/DEPLOY_RUNBOOK.md).

## API 목록

응답 형식은 컨트롤러 참고 (별도 global prefix 없음). 목록 API는 페이지네이션 공통 응답 `{ data, total, page, limit, totalPages }`을 사용하며, `page`/`limit` 기본값은 각각 `1`/`20` (`limit` 최대 `100`), `sortOrder` 기본값은 `ASC`.

**관리자 인증**: `/admin/*`(로그인 제외), `POST /scrape/*`, `GET /scrape-source-health`는 `Authorization: Bearer <토큰>`(관리자 로그인) 또는 `X-Admin-Key: <운영 키>`(서버 `.env`의 `ADMIN_API_KEY`, 서버 안 호출용)가 있어야 하고 없으면 401입니다. 앱이 쓰는 조회 API(`GET /app-notices/active` 포함)와 `POST /app-events`는 인증 없이 열려 있습니다. CORS는 `ADMIN_WEB_ORIGINS`(기본 `https://shot013.github.io`, `http://localhost:5173`)만 허용합니다.

**현재 시즌**: `seasonYear`를 생략하면 현재 시즌을 씁니다(`src/modules/game/application/season.service.ts`). 현재 시즌은 정규시즌 개막 7일 전이 지난 가장 최근 시즌이라, 비시즌(1월~개막 전)에는 직전 시즌을 그대로 보여 줍니다. 일정이 하나도 없으면 KST 오늘의 연도를 쓰고, 서버 `.env`의 `CURRENT_SEASON_YEAR`(4자리 연도)가 있으면 그 값을 씁니다(비상용, 재시작 후 적용).

쿼리 값의 형식이 틀리면 400을 반환합니다: enum 쿼리(`/games`의 `status`·`series`, `/game-stats`의 `statType`, `/scrape-source-health`의 `status`)는 목록 밖의 값(대소문자 구분, 응답에 허용 값 표시), `seasonYear`와 페이징이 없는 목록의 `limit`(`/records/*`, `/season-stats/*`, `/scrape-source-health`)은 양의 정수가 아닌 값, 날짜 쿼리(`/games`의 `gameDate`, `/game-results/recent`의 `date`)는 실제로 없는 날짜나 `YYYY-MM-DD`가 아닌 값. 페이징 목록의 `page`/`limit`은 지금처럼 잘못된 값이면 기본값을 씁니다.

### Games (`src/modules/game`)

| Method | Path | Query/Body | 설명 |
| --- | --- | --- | --- |
| GET | `/games` | `seasonYear`, `gameDate`, `status`(`SCHEDULED`\|`IN_PROGRESS`\|`FINISHED`\|`CANCELLED`\|`POSTPONED`), `series`(`REGULAR`\|`WILDCARD`\|`SEMI_PLAYOFF`\|`PLAYOFF`\|`KOREAN_SERIES`), `teamCode`, `page`, `limit`, `sortBy`(`scheduledAt`\|`gameDate`\|`seasonYear`\|`homeScore`\|`awayScore`), `sortOrder`(`ASC`\|`DESC`) | 경기 목록 조회 (정규시즌 + 포스트시즌) |
| GET | `/games/:id` | - | 경기 단건 조회 |

- 응답에 `series`(정규시즌 `REGULAR`, 포스트시즌 `WILDCARD`/`SEMI_PLAYOFF`/`PLAYOFF`/`KOREAN_SERIES`)와 `seriesGameNumber`(포스트시즌 차전, 예: KS 3차전 → `3`. 정규시즌은 `null`) 포함

- 응답에 `homeStarterPitcher`/`awayStarterPitcher`(선발투수, 네이버 스포츠 일정 API로 보정) 포함. 선발 예고 전이면 `null`
- 응답에 `preview`(경기 시작 전에만 값이 채워짐, 그 외 상태는 `null`) 포함: KBO GameCenter 프리뷰 탭에서 스크랩한 `away`/`home`별 `team`(`record`/`recentForm`/`era`/`battingAverage`/`avgRunsScored`/`avgRunsAllowed`)과 `pitcher`(`name`/`style`/`seasonRecord`/`headToHeadRecord`/`era`/`war`/`games`/`avgInnings`/`qualityStarts`/`whip`), `scrapedAt`으로 구성됨(출처: `game-preview` 모듈)

### Game Previews (`src/modules/game-preview`)

| Method | Path | Query/Body | 설명 |
| --- | --- | --- | --- |
| GET | `/game-previews/:gameId` | - | 경기 프리뷰(팀 전력비교/선발투수 매치업) 단건 조회. 없으면 404 |

### Game Stats (`src/modules/game-stats`)

| Method | Path | Query/Body | 설명 |
| --- | --- | --- | --- |
| GET | `/game-stats` | `gameId`, `teamCode`, `statType`(`BATTING`\|`PITCHING`), `page`, `limit`, `sortBy`(`id`\|`teamCode`\|`playerName`\|`homeRuns`\|`rbi`\|`battingAverage`\|`era`), `sortOrder` | 경기별 선수 기록 목록 조회 |
| GET | `/game-stats/:id` | - | 선수 기록 단건 조회 |

- 투수 행(`statType: PITCHING`)에는 `runsAllowed`(실점, 자책점은 `earnedRuns`), `pitchCount`(투구 수), `appearanceOrder`(팀 안 등판 순서, 선발 = 1)가 있다. 경기 요약의 투수 교체 표에 쓰며, 출처에 없거나 아직 수집 전이면 `null`

### Game Results (`src/modules/game-results`)

| Method | Path | Query | 설명 |
| --- | --- | --- | --- |
| GET | `/game-results/recent` | `date`(`YYYY-MM-DD`, 미지정 시 가장 최근에 종료 경기가 있는 날짜) | 특정 날짜의 종료 경기 결과 목록 조회 |

- 경기별로 베스트 활약 타자(`bestPerformer`: 타점 → 안타 → 득점 순으로 비교해 선정, 홈런 데이터 미보유로 비교 기준에서 제외)와 승/패/세이브/홀드 투수 기록(`pitchers`)을 함께 반환
- 해당 날짜에 `game-stats`가 아직 스크래핑되지 않은 경기는 `bestPerformer: null`, `pitchers: []`
- 포스트시즌 경기도 포함됨 (다른 시즌 단위 집계와 달리 정규시즌으로 거르지 않음)

### Game Summaries (`src/modules/game-summaries`)

| Method | Path | Query | 설명 |
| --- | --- | --- | --- |
| GET | `/game-summaries/:gameId` | - | 경기 요약(이닝별 점수, 득점 장면, 투수 교체, 대타) 조회. 요약이 없으면 404 |

- 응답: `gameId`, `homeTeamCode`, `awayTeamCode`, `lineScore`, `scoringPlays`, `pitching`, `pinchHitters`. 팀 칩과 경기 스코어 카드는 기존 `/game-results/recent`를 그대로 쓴다
- `lineScore`: `inningCount`(연장 포함 이닝 수)와 `away`/`home`별 `teamCode`, `innings`(길이 `inningCount`, 하지 않은 이닝은 `null`이고 앱은 표기하지 않음. 예: 이미 이긴 홈 팀의 9회말), `runs`, `hits`, `errors`, `walks`
- `scoringPlays[]`: 점수가 바뀐 장면마다 `inning`, `half`(`TOP`\|`BOTTOM`), `teamCode`(득점 팀), `description`(예: `정내야 3점 홈런`, `대타 표중견 1타점 2루타`, 타석 외 득점은 문자중계 원문), 그 뒤 점수 `homeScore`/`awayScore`, `isReversal`(리드 팀이 바뀜), `isTying`(동점이 됨)
- `pitching.away[]`/`pitching.home[]`: 등판 순서대로 `playerId`, `playerName`, `role`(`STARTER`\|`RELIEVER`), `entry`(선발은 `null`, 구원은 `inning`, `half`, `outs`, `runners`(주자가 있는 루 번호 배열, 빈 배열 = 주자 없음), `atInningStart`), `outs`(잡은 아웃 수, 5.1이닝 = `16`), `pitchCount`, `runs`(실점), `decision`(`WIN`\|`LOSS`\|`SAVE`\|`HOLD`\|`null`). 등판 상황의 `outs`/`runners`는 출처에 없으면 `null`
- `pinchHitters.summary.away`/`home`: `teamCode`, `count`(대타 수), `atBats`, `hits`, `rbi`. `pinchHitters.appearances[]`: `inning`, `half`, `teamCode`, `playerId`/`playerName`(대타), `replacedPlayerId`/`replacedPlayerName`, `pitcherId`/`pitcherName`(상대 투수), `resultText`(예: `2루타`, `삼진`, `유격수 땅볼`), `isHit`, `rbi`(그 타석 전후 점수 차, 점수를 모르면 `null`). 타석 전에 다시 교체되거나 이닝이 끝난 대타는 결과 필드가 `null`/`false`/`0`
- 점수표(`game_line_scores`)가 저장된 경기만 요약이 있다고 본다. 경기가 없거나 점수표가 아직 없으면 404 (앱은 "아직 이 경기의 요약 정보가 없습니다."를 보임). 문자중계가 아직 없으면 `scoringPlays`, `pinchHitters.appearances`는 빈 배열이고 투수 `entry`는 `null`
- 저장된 원본(점수표, 문자중계 이벤트, 박스스코어)으로 요청 때 계산하며, 응답은 인메모리 캐시(`CACHE_TTL_MS`, 기본 5분)에 둔다. 404는 캐시하지 않는다

### Standings (`src/modules/standings`)

| Method | Path | Query/Body | 설명 |
| --- | --- | --- | --- |
| GET | `/standings` | `seasonYear`(미지정 시 현재 시즌), `page`, `limit`, `sortBy`(`rank`\|`winRate`\|`gamesBehind`\|`wins`\|`losses`\|`gamesPlayed`), `sortOrder` | 시즌 순위 목록 조회 |

- 각 행에는 순위/승패/승률/게임차 외에 팀 타율(`battingAverage`), 팀 평균자책(`era`), 팀 득점(`runsScored`), 팀 실점(`runsAllowed`)이 포함됨. 이 값들은 `game-stats`/`game`의 **정규시즌** 종료 경기만 집계해 순위 스크랩 시점에 함께 계산·저장됨(요청마다 재계산하지 않음, 포스트시즌 제외)

### Teams (`src/modules/teams`)

| Method | Path | Query | 설명 |
| --- | --- | --- | --- |
| GET | `/teams` | `seasonYear` | 시즌 팀 요약 목록 조회 |
| GET | `/teams/:code` | `seasonYear` | 팀 상세 조회 (요약 + 로스터) |

- `seasonYear` 미지정 시 현재 시즌. `:code`는 대문자로 정규화되어 조회됨
- 요약에는 팀 코드(`teamCode`)/팀명(`teamName`)/순위/승패/승률/게임차/팀 타율(`battingAverage`)/팀 평균자책(`era`)/팀 득점(`runsScored`)/팀 실점(`runsAllowed`)/최근 5경기 폼(`recentForm`, 정규시즌 경기 기준)이 포함되며 `standings`(타율/평균자책/득점/실점 포함) + `game`(최근 폼)을 조합해 만듦

### Players (`src/modules/players`)

| Method | Path | Query | 설명 |
| --- | --- | --- | --- |
| GET | `/players` | `search`, `teamCode`, `position`, `seasonYear`, `page`, `limit`, `sortOrder` | 선수 목록 조회 |
| GET | `/players/:id` | `seasonYear` | 선수 상세 조회 |

- `position`: `PITCHER`\|`CATCHER`\|`INFIELDER`\|`OUTFIELDER` (대소문자 무관). `seasonYear` 미지정 시 현재 시즌
- 목록 응답의 각 선수에는 시즌 대표 기록(`primaryStat`, 없으면 `"기록 없음"`)이, 상세 응답에는 시즌 타/투 기록 라인(`statLines`)과 상대팀별 타율(타자)/피안타율(투수) 목록(`vsTeamStats`, 팀별 `teamCode`/`teamName`/`games`/`avg`)이 포함됨
- 상세 응답에는 추가로 타자 전용 `vsPitcherStats`(상대 투수별 안타율: `pitcherId`/`pitcherName`/`pitcherTeamCode`/`atBats`/`hits`/`avg`)와 투수 전용 `vsBatterStats`(상대 타자별 삼진율: `batterId`/`batterName`/`batterTeamCode`/`atBats`/`strikeouts`/`strikeoutRate`)가 포함됨(포지션에 맞지 않는 쪽은 빈 배열). `plate-appearances`(타석 단위 문자중계 스크랩)를 시즌 단위로 집계해 만듦. 공식 기록과 같게 "번트안타"는 안타(타수 포함), "스트라이크 낫아웃"은 삼진(타수 포함)으로 셈. `strikeoutRate`는 삼진 ÷ 타수
- `vsTeamStats`/`vsPitcherStats`/`vsBatterStats`는 정규시즌 경기만 집계함 (포스트시즌 제외)
- `vsPitcherStats`/`vsBatterStats`는 표본이 너무 적은 매치업(예: 1타수 1안타)을 걸러내기 위해 시즌 개막 이후 경과 개월 수에 비례하는 최소 타수 기준(`minAtBats`)을 만족하는 매치업만 포함함 — 자세한 산출 근거는 [`docs/MATCHUP_SAMPLE_THRESHOLD.md`](docs/MATCHUP_SAMPLE_THRESHOLD.md) 참고

### Records (`src/modules/records`)

| Method | Path | Query | 설명 |
| --- | --- | --- | --- |
| GET | `/records/batters` | `seasonYear`, `limit` | 타자 시즌 리더보드 |
| GET | `/records/pitchers` | `seasonYear`, `limit` | 투수 시즌 리더보드 |

- `seasonYear` 미지정 시 현재 시즌. `game-stats`를 시즌 단위로 집계해 만듦
- 각 리더보드 항목에는 `playerId`가 포함됨(`players` 테이블에서 팀코드+이름으로 매칭; 매칭 실패 시 `null`)

### Player Movements (`src/modules/player-movements`) — 전력 보강 현황

| Method | Path | Query | 설명 |
| --- | --- | --- | --- |
| GET | `/player-movements` | `seasonYear`(선택, 양의 정수), `page`, `limit`(기본 1000 = `MAX_LIMIT`) | 한 시즌 대비 기간의 KBO 선수 이동. `{ seasonYear, from, to, lastScrapedAt, movements: [{ id, date, teamCode, direction, type, category, playerName, position, otherTeamCode, major, counted, detail }], total, page, limit, totalPages }`. 인증 없음. `limit`을 주지 않으면 시즌 전체(수백 줄)가 한 쪽에 담김 |

- `seasonYear` 미지정 시 대비 중인 시즌: 현재 시즌의 한국시리즈가 끝난(한 팀이 4승) 다음 날부터 다음 해, 그전에는 현재 시즌
- 기간: `from` = 직전 시즌 한국시리즈 마지막 경기 다음 날(모르면 직전 해 11월 1일), `to` = 그 시즌 한국시리즈 마지막 경기일(안 끝났으면 `null`). `movements`는 날짜 최신순, 같은 날은 공시 순서
- `direction`: `in`(영입) \| `stay`(잔류) \| `out`(이탈) \| `null`(잔류·이적을 정하지 못한 FA 계약, FA 자격취득). `type`: `fa` \| `trade` \| `second_draft` \| `compensation` \| `release` \| `voluntary_retire` \| `military` \| `registration` \| `reinstatement` \| `rehab` \| `fa_eligible`. `category`는 KBO 표의 항목 이름 그대로(예: "웨이버", "치료·재활명단"). `major`는 앞의 넷이면 `true`. `counted`는 구단별 영입·잔류·이탈 수에 세는지로, `rehab`·`fa_eligible`은 `false`(명세 v1.3, KAN-123)
- 변환: 트레이드·트레이드(웨이버)·2차 드래프트·FA 보상선수는 비고("키움→롯데")로 받은 구단 `in`과 보낸 구단 `out` 두 항목을 만든다. FA 계약·해외 복귀 FA 계약은 계약일 이전 550일 안의 같은 선수 FA 자격취득(같은 포지션 우선)과 팀이 같으면 `stay`, 다르면 계약 구단 `in` + 원 구단 `out`, 없으면 `null`(해외 복귀 FA는 `in`). 자유계약선수·웨이버·군보류 자유계약선수·자유계약선수-참가활동정지는 `release`, 임의해지는 `voluntary_retire`, 군보류는 `military`(모두 `out`). 소속선수 추가 등록은 `registration`, 임의해지 복귀는 `reinstatement`(둘 다 `in`), 치료·재활명단·재활선수(외국인 선수)는 `rehab`(`out`, `counted: false`). FA 자격취득은 FA 계약 판단에 쓰고, 기간 안의 것은 `fa_eligible`(`direction: null`, `counted: false`, 자격을 얻은 구단)로도 내려 준다. 신인 지명권 트레이드는 `playerName` "신인 지명권", `position` "지명권", `detail`에 "2027 신인드래프트 3R"
- `lastScrapedAt`: 마지막으로 수집에 성공해 저장한 시각(없으면 `null`). 저장: `player_transactions`(KBO 원본 공시 한 줄씩). 잘못 들어온 줄은 관리 화면 없이 DB에서 직접 고친다. 명세 원문은 지라 KAN-113 댓글
- 다음 시즌 개막일은 새 API 없이 `GET /games?seasonYear=<다음 시즌>&series=REGULAR&sortBy=scheduledAt&limit=10`의 첫 `gameDate`로 본다

### Scrape (`src/modules/scrape`) — 관리자 인증 필요

| Method | Path | Query/Body | 설명 | 스케줄러 등록 |
| --- | --- | --- | --- | --- |
| POST | `/scrape/games` | body: `seasonYear`(미지정 시 현재 시즌), `gameMonth`(`01`~`12`, 미지정 시 현재 KST 월) | 해당 월의 정규시즌·포스트시즌 경기 일정/결과 스크래핑 실행 | O (17시~다음날 1시 매 정시 — 현재 월. 추가로 경기 시간대에는 그 외 시각에도 매 정시 — 아래 참고) |
| POST | `/scrape/game-previews` | body: `gameDate`(`YYYY-MM-DD`, 미지정 시 오늘) | 경기 시작 전(GAME_STATE_SC=1)인 정규시즌·포스트시즌 경기의 프리뷰(팀 전력비교/선발투수 매치업) 스크래핑 실행. 포스트시즌 경기는 그 시리즈(WC/준PO/PO/KS) 안의 기록만 담음 | O (매일 09:00 KST) |
| POST | `/scrape/standings` | body: `seasonYear`(미지정 시 현재 시즌) | 순위표 스크래핑 실행 | O (시즌 중 17시~다음날 1시 매 정시, 비시즌 매일 17시). KBO 페이지의 시즌이 요청 시즌과 다르면 저장하지 않고 실패로 남김 |
| POST | `/scrape/game-stats` | body: `gameId`(필수) | 특정 경기의 선수 기록 스크래핑 실행 (점수표는 저장하지 않음) | O (17시~다음날 1시, 매 정시 — 당일 경기 중 `IN_PROGRESS` 상태만 자동 대상. 종료 경기의 박스스코어는 `/scrape/play-by-play` 회차가 함께 저장) |
| POST | `/scrape/game-stats/backfill` | body: `seasonYear`(미지정 시 현재 시즌) | 시즌 전체 `FINISHED` 경기의 박스스코어를 재스크랩(upsert)해 백필 | X (일회성/수동 트리거) |
| POST | `/scrape/roster` | body: `teamCode`(미지정 시 전체 팀) | 팀 로스터(포지션/등번호/출신교) 스크래핑 실행 | O (매일 18:00 KST) |
| POST | `/scrape/player-movements` | - | 올해(1월에는 지난해도) KBO 선수 이동 현황의 수집 항목 17개를 받아 `player_transactions`에 저장 | O (매일 10:00, 16:00 KST) |
| POST | `/scrape/play-by-play` | body: `gameId`(필수) | 특정 경기의 박스스코어, 타석 단위 문자중계(타자-투수 매치업/결과), 경기 이벤트(득점·교체), 점수표를 차례로 스크래핑·저장. 응답의 `itemsScraped`는 저장한 타석 수 | O (17시~다음날 1시, 매 정시 — 당일 경기 중 `FINISHED` 상태만 자동 대상) |
| POST | `/scrape/play-by-play/backfill` | body: `seasonYear`(미지정 시 현재 시즌) | 시즌 전체 `FINISHED` 경기를 `/scrape/play-by-play`와 같은 흐름으로 재스크랩해 백필 (경기 요약 백필도 이것 하나로 됨) | X (일회성/수동 트리거) |

- `/scrape/games` 스케줄러는 매시 정각에 깨어나 아래 경우에만 실제로 스크랩함 (`scrape.scheduler.ts`, `scrape-schedule.ts`). 이전 회차가 아직 끝나지 않았으면 그 회차는 건너뜀
  - 시즌 중(어제~7일 뒤에 경기가 있음) 17시~다음날 1시: 이번 달 (경기가 없는 날의 기본 주기)
  - 비시즌 매일 17시: 이번 달과 다음 달, 다음 시즌(현재 시즌 + 1)의 3월·4월. KBO가 다음 시즌 일정을 발표하면 그날 들어와 앱 비시즌 홈의 개막 카운트다운에 쓰이고 현재 시즌이 넘어가게 하며, 경기 0건은 실패가 아닌 0건 성공으로 남김
  - 경기 시간대: 오늘·어제(KST) 경기 중 시작 10분 전부터 `FINISHED`가 될 때까지(취소·연기 제외, 시작 후 최대 6시간)인 경기가 있으면 그 경기가 속한 달. 자정을 넘겨 끝나는 월말 경기도 해당 월로 갱신됨
- 시즌 기록(`/scrape/season-stats`) 스케줄도 순위와 같이 시즌 중 매 저녁 정시, 비시즌 매일 17시에만 돌고, KBO 페이지의 시즌이 다르면 저장하지 않음
- 경기 대상 날짜(프리뷰·박스스코어·문자중계)는 KST 새벽 6시에 바뀌는 경기일로 고름 (자정 넘어 0~1시 회차는 전날 경기)
- 모든 스크래핑 외부 요청에는 15초 타임아웃이 걸려 있음 (`scrape-request.ts`)

### App Events (`src/modules/app-metrics`) — 앱이 호출

| Method | Path | Query/Body | 설명 |
| --- | --- | --- | --- |
| POST | `/app-events` | body: `events`(배열, 1~100개, 본문 100KB 이하) | 앱이 모아 보낸 지표 이벤트 저장. 202 `{ accepted, duplicated, rejected, errors: [{ index, reason }] }` |

- 이벤트 필드(정책서 6.3 "사용 지표 수집 형식"): `eventId`(UUID, 중복 제거), `eventType`(`start`\|`screen`\|`action`\|`error`), `name`(1~100자), `route`·`previousRoute`(최대 255자, null 가능), `params`(객체 또는 null, JSON 1,000자 이하. 오류는 `message`를 목록에 보임), `installId`·`sessionId`(UUID), `appVersion`(최대 32자), `platform`(`android`\|`ios`), `osVersion`(최대 64자, null 가능), `occurredAt`(ISO 8601, 7일 전 ~ 10분 후)
- 형식이 틀린 이벤트만 빼고 저장한다(`errors`는 앞 10개). 이미 받은 `eventId`는 `duplicated`로 세고 다시 저장·집계하지 않는다. 묶음 모양이 틀리거나 0개·100개 초과면 400, 100KB 초과는 413
- 같은 IP 1분 120회 또는 같은 `installId` 1분 20회를 넘으면 429(`Retry-After` 초). IP는 CloudFront 원본 헤더가 맞을 때만 전달 헤더에서 읽고 저장하지 않는다
- 원본은 `app_events`(옛 `action_logs`를 넓힘)에 90일, 새로 저장된 이벤트만 메모리에서 1시간 구간별(종류·이름·화면·직전 화면·앱 버전·플랫폼)로 합산해 1분마다 `app_event_metrics`에 upsert, 한국 날짜별 설치는 `app_daily_installs`에 계속 보관
- 매일 04:40 KST: 90일 지난 1시간 집계를 하루(KST) 단위로 합치고, 90일 지난 원본을 지움

### App Notices (`src/modules/app-notices`) — 진입 차단 공지

| Method | Path | Query/Body | 설명 |
| --- | --- | --- | --- |
| GET | `/app-notices/active` | `platform`(`android`\|`ios`, 선택), `appVersion`(예 `2.1.0`, 선택) | 앱이 열릴 때 띄울 공지 하나. `{ notice: null }` 또는 `{ notice: { id, type, title, message, startsAt, endsAt } }`. 인증 없음, `Cache-Control: no-store` |
| GET | `/admin/app-notices` | `page`, `limit`(기본 20) | `{ serverTime, data: [{ id, type, title, message, enabled, startsAt, endsAt, minVersion, status, createdAt, updatedAt }], total, page, limit, totalPages }` (최근 수정순). 관리자 인증 필요 |
| POST | `/admin/app-notices` | body: `type`, `title`, `message`(필수), `enabled`(기본 false), `startsAt`, `endsAt`, `minVersion` | 공지 등록. 201 공지 객체. 관리자 인증 필요 |
| POST | `/admin/app-notices/:id` | body: 위 필드 중 바꿀 것만 | 공지 수정(켜기·끄기 포함). 200 공지 객체, 없는 id는 404. 관리자 인증 필요 |
| POST | `/admin/app-notices/:id/delete` | - | 공지 삭제. 200 `{ id, deleted: true }`, 없는 id는 404. 관리자 인증 필요 |

- `type`: `maintenance`(점검) \| `force_update`(강제 업데이트) \| `etc`(그 외). 시각은 ISO 8601 UTC, `startsAt`·`endsAt`는 각각 null 가능(null이면 제한 없음)
- 앱에 뜨는 조건: 켜짐 + 시작이 없거나 지남 + 종료가 없거나 아직 안 됨. 강제 업데이트는 `appVersion`(`+빌드 번호`는 무시)이 `minVersion`보다 낮을 때만이고, `appVersion`이 없거나 해석할 수 없으면 대상에서 뺀다. 여러 개면 점검 > 강제 업데이트 > 그 외, 같은 종류는 최근 수정한 것 하나. `platform`은 아직 판정에 쓰지 않고 다른 값만 400
- `status`(지금 시각 기준 계산): `ended`(종료 지남, 켜짐과 무관) > `off`(꺼짐) > `scheduled`(시작 전) > `active`(노출 중)
- 검증(400): `type` 세 값, `title` 공백 제거 후 1~30자, `message` 1~300자(줄바꿈 가능), `enabled` boolean, 시각은 ISO 8601 또는 null이고 `endsAt` > `startsAt`, 강제 업데이트는 `minVersion`(`숫자.숫자.숫자`) 필수이며 다른 종류의 `minVersion`은 null로 저장. 수정은 기존 값과 합친 결과로 검증하고, 알 수 없는 필드는 무시
- 저장: `app_notices`. 삭제는 행을 지운다. 명세 원문은 지라 KAN-100 댓글

### Scrape Source Health (`src/modules/scrape-source-health`)

| Method | Path | Query/Body | 설명 |
| --- | --- | --- | --- |
| GET | `/scrape-source-health` | `sourceName`, `status`(`SUCCESS`\|`FAILURE`), `limit` | 스크래핑 소스별 최근 실행 상태 조회. 관리자 인증 필요 |

### Admin (`src/modules/admin-auth`, `src/modules/admin-metrics`) — 관리자 웹용

| Method | Path | Query/Body | 설명 |
| --- | --- | --- | --- |
| POST | `/admin/auth/login` | body: `username`, `password` | `{ accessToken, tokenType: "Bearer", expiresIn }`(초, 기본 43200). 틀리면 401, 같은 IP에서 10분 안에 5번 틀리면 10분간 429, 계정이 설정되지 않았으면 503 |
| GET | `/admin/auth/me` | - | `{ username }` |
| GET | `/admin/overview` | `from`, `to`, `scope` | `{ from, to, scope, server: { requestCount, serverErrorCount, errorRate, avgMs, p95Ms }, scrape: { runCount, failureCount, successRate }, db: { calls, avgMs, slowestQuery: { queryId, query, maxMs } \| null }, app: { todayUserCount, yesterdayUserCount, errorCount }, recentErrors: [{ source: "server"\|"scrape"\|"app", occurredAt, title, message }] }` (최근 오류 10건, `app`의 오늘·어제는 KST 날짜, `server`와 서버 최근 오류는 `scope` 기준) |
| GET | `/admin/server/endpoints` | `from`, `to`, `scope` | `{ from, to, scope, totals: { requestCount, clientErrorCount, serverErrorCount, errorRate, avgMs, p95Ms, directCount, cloudfrontCount }, items: [{ method, route, category, requestCount, clientErrorCount, serverErrorCount, errorRate, avgMs, p95Ms, maxMs }] }` (요청 수 내림차순) |
| GET | `/admin/server/timeseries` | `from`, `to`, `interval`, `method`, `route`, `scope` | `{ interval, scope, items: [{ time, requestCount, serverErrorCount, avgMs, p95Ms }] }` (`method`·`route` 생략 시 전체, 앱 외 라우트를 보려면 `scope=all`을 함께 준다) |
| GET | `/admin/server/status-codes` | `from`, `to`, `interval`, `scope` | `{ interval, scope, items: [{ time, statusCode, count }] }` |
| GET | `/admin/server/errors` | `from`, `to`, `page`, `limit`, `scope` | 5xx 원본 목록 `{ scope, data: [{ id, occurredAt, method, route, category, path, statusCode, message, via }], total, page, limit, totalPages }` (최신순) |
| GET | `/admin/scrape/sources` | `from`, `to` | `{ from, to, items: [{ sourceName, runCount, successCount, failureCount, successRate, avgMs, maxMs, itemsScraped, lastRunAt, lastStatus }] }` |
| GET | `/admin/scrape/timeseries` | `from`, `to`, `interval` | `{ interval, items: [{ time, sourceName, runCount, failureCount, avgMs }] }` |
| GET | `/admin/scrape/errors` | `from`, `to`, `sourceName`, `page`, `limit` | 스크랩 실패 목록 `{ id, sourceName, scrapedAt, httpStatusCode, errorMessage, targetUrl }` (최신순) |
| GET | `/admin/scrape/status` | - | 지금 기준 수집 상태 `{ checkedAt, inSeason, items: [{ sourceName, schedule: "SCHEDULED"\|"GAME_DAY"\|"MANUAL", state: "OK"\|"STALLED"\|"FAILING"\|"IDLE"\|"MANUAL", lastRunAt, lastStatus, lastSuccessAt, consecutiveFailures, expectedAt, nextExpectedAt }] }` (소스 9개 고정 순서, 기록이 없어도 포함. 판단 기준은 아래) |
| GET | `/admin/app/meta` | - | `{ collectionStartedAt, appVersions, platforms }` (수집 시작일과 필터 목록) |
| GET | `/admin/app/starts` | `from`, `to`, `interval` | `{ from, to, interval, totals: { startCount, userCount, newInstallCount, avgDailyUserCount }, items: [{ time, startCount, userCount, newInstallCount }], versions: [{ appVersion, userCount }], osVersions: [{ platform, osVersion, userCount }] }` |
| GET | `/admin/app/screens` | `from`, `to` | `{ from, to, items: [{ name, viewCount }] }` (내림차순) |
| GET | `/admin/app/screens/timeseries` | `from`, `to`, `interval`, `name` | `{ interval, items: [{ time, viewCount }] }` (`name` 생략 시 전체) |
| GET | `/admin/app/screens/referrers` | `from`, `to`, `name`(필수) | `{ name, items: [{ previousRoute, count }] }` (`previousRoute` null = 첫 화면) |
| GET | `/admin/app/actions` | `from`, `to` | `{ from, to, items: [{ name, count }] }` |
| GET | `/admin/app/actions/timeseries` | `from`, `to`, `interval`, `names`(쉼표 구분) | `{ interval, items: [{ time, name, count }] }` (`names` 생략 시 기간 상위 5개) |
| GET | `/admin/app/errors/summary` | `from`, `to` | `{ from, to, totals: { errorCount, userCount }, byType: [{ name, count }], byScreen: [{ route, count }], byVersion: [{ appVersion, count }] }` |
| GET | `/admin/app/errors` | `from`, `to`, `name`, `page`, `limit` | 앱 오류 원본 목록 `{ id, occurredAt, name, route, appVersion, platform, osVersion, message, params }` (최신순, 90일) |
| GET | `/admin/db/queries` | `from`, `to`, `sortBy`(`totalMs`\|`calls`\|`avgMs`\|`maxMs`, 기본 `totalMs`), `limit`(기본 20, 최대 100) | `{ from, to, enabled, totals: { queryCount, calls, avgMs, maxMs, totalMs }, items: [{ queryId, query, calls, avgMs, maxMs, totalMs, share }] }` (`sortBy` 내림차순, `totals`는 `limit`과 무관하게 전체) |
| GET | `/admin/db/timeseries` | `from`, `to`, `interval`, `queryId` | `{ interval, items: [{ time, calls, avgMs, maxMs, totalMs }] }` (`queryId` 생략 시 전체) |

- 서버 지표 조회(`/admin/overview`의 `server`, `/admin/server/*`)의 `scope`: `app`(기본)은 앱 API만, `all`은 모든 요청이고 그 밖의 값은 400입니다. `category`는 `app`(앱) / `app-events`(지표 수집, `POST /app-events`) / `admin`(관리자, `/admin/*`) / `ops`(운영, `/scrape/*`, `/scrape-source-health`) / `unmatched`(없는 주소, `(unmatched)`)이고 `app`만 기본 보기에 들어갑니다. 수집은 범위와 무관하게 모든 요청을 그대로 쌓습니다.
- `from`/`to`는 ISO 8601. 기본은 최근 24시간, 최대 92일, 형식이 틀리거나 `from >= to`면 400. 응답 시각은 UTC ISO 문자열
- `interval`은 `hour`\|`day`, 기본은 기간 3일 이하면 `hour` 아니면 `day`. 묶음 경계는 KST
- 목록은 `{ data, total, page, limit, totalPages }`, `limit` 기본 20·최대 100
- `/admin/scrape/status`의 `state`는 `MANUAL`(보충 2개) → `IDLE`(박스스코어·문자중계인데 이번 경기일에 대상 경기 — 진행 중/종료 — 가 없음) → `STALLED`(예정 회차 `expectedAt` + 30분이 지났는데 그 뒤 실행 기록 없음) → `FAILING`(마지막 실행 실패, `consecutiveFailures` = 마지막 성공 뒤 실패 수) → `OK`(0건 성공 포함) 순으로 정한다. 예정 회차는 스케줄러와 같은 상수(`scrape-schedule.ts`)로 계산한다: 일정·순위·시즌 기록은 시즌 중 17시~다음날 1시 매시, 비시즌(`inSeason=false`) 매일 17시, 프리뷰 매일 9시, 명단 매일 18시. 박스스코어·문자중계는 대상 경기가 있을 때 저녁 회차이고, 그 경기일 첫 실행 뒤부터(첫 실행 전이면 경기 시작 + 1시간 / + 5시간 뒤 회차부터) 판단한다 (`scrape-status.ts`)
- `errorRate`는 5xx / 전체, `successRate`는 성공 / 실행. 데이터가 없으면 `null`. `p95Ms`는 응답 시간 구간 히스토그램(5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000ms 상한)으로 구한 근삿값
- `/admin/app/*`은 모두 선택 필터 `appVersion`, `platform`을 받는다. 순위·추이는 1시간 집계에서, 사용자 수(고유 `installId`)는 원본(합계와 `hour` 묶음)이나 한국 날짜별 설치(`day` 묶음, 새 설치 = 처음 본 날, 일평균, 버전·OS 분포)에서 센다. `hour` 묶음의 `newInstallCount`는 0. 시계열은 값이 있는 구간만 내려간다
- DB: `queryId`는 Postgres queryid(부호 있는 bigint)라 문자열, `query`는 `$1` 자리표시자로 정규화된 SQL(최대 10,000자), `share`는 쿼리 totalMs / 전체 totalMs. `enabled`는 운영 DB에 `pg_stat_statements`가 켜져 있는지. 값은 1시간 단위라 진행 중인 시간은 보이지 않고, `maxMs`는 시간 구간의 실제 최댓값. `sortBy`·`queryId` 형식이 틀리면 400
- `route`는 `/games/:id` 같은 라우트 패턴이고 매칭되지 않은 요청은 `(unmatched)`. `via`는 `direct`\|`cloudfront`(CloudFront 원본 헤더 `X-Origin-Verify`가 `CLOUDFRONT_ORIGIN_SECRET`과 같을 때만)

### Server Metrics (`src/modules/server-metrics`, 엔드포인트 없음)

- 모든 요청(OPTIONS 제외)을 미들웨어가 메서드·라우트 패턴·상태 코드·접속 경로별로 메모리에서 1시간 구간에 합산하고 1분마다 `request_metrics`에 upsert. 5xx는 경로와 예외 메시지를 `server_error_logs`에 따로 저장(1분에 최대 500건). 앱 종료 시 남은 값을 씀
- 매일 04:30 KST: 90일 지난 1시간 집계를 하루(KST) 단위로 합치고, 30일 지난 5xx 원본을 지움

### DB Metrics (`src/modules/db-metrics`, 엔드포인트 없음)

- 매시 정각 KST: `pg_stat_statements`(현재 DB, 최상위 쿼리. DB 지표 테이블을 읽고 쓰는 쿼리, `pg_stat_statements` 자체, 시스템 카탈로그·시퀀스 조회(`pg_dump` 백업), 마이그레이션 러너의 `migrations`·버전·스키마 조회는 제외하며 조회 API도 같은 조건으로 거름)를 읽어 직전 1시간 구간으로 `db_query_metrics`에 저장하고 통계를 비움(`pg_stat_statements_reset`). SQL 문장은 `db_queries`에 queryid별 한 줄. 확장이 로드되지 않았으면 건너뜀
- 매일 04:40 KST: 30일 지난 1시간 집계를 하루(KST) 단위로 합침
- 설정과 배포 시 DB 재시작은 [런북 9.6](./docs/DEPLOY_RUNBOOK.md#96-db-지표-pg_stat_statements)

### Example (`src/modules/example`, 템플릿 전용)

새 모듈 작성 시 복사하는 더미 템플릿으로, 실제 서비스 API는 아닙니다.

| Method | Path | Query/Body | 설명 |
| --- | --- | --- | --- |
| GET | `/examples` | - | 예시 목록 조회 (인메모리) |
| GET | `/examples/:id` | - | 예시 단건 조회 |
| POST | `/examples` | body: `name`(필수), `description` | 예시 생성 |

## API 호출 플로우

모든 API는 `Controller → Service → Repository(TypeORM) → DB` 계층을 통과합니다. `domain`은 Nest/TypeORM을 모르는 순수 인터페이스·엔티티만 가지고, `infrastructure`가 이를 구현합니다 (자세한 규칙은 `.claude/rules/architecture.md` 참고).

### 조회 API — Games / Game Stats / Standings / Scrape Source Health

```
Controller (application/*.controller.ts)
  → Service (application/*.service.ts)
    → Repository 인터페이스 (domain/repositories/*.repository.ts, DI 토큰)
      → Repository 구현체 (infrastructure/repositories/*.repository.impl.ts)
        → TypeORM Entity (infrastructure/orm/*.orm-entity.ts) → Postgres
```

예: `GET /games` → `GameController.findAll` → `GameService.findAll` → `GAME_REPOSITORY` 토큰으로 주입된 구현체가 쿼리 실행 → ORM 결과를 domain `Game` 엔티티로 변환해 페이지네이션 응답으로 반환. `Game Stats`/`Standings`/`Scrape Source Health` 조회도 동일한 구조입니다.

- `GET /player-movements`는 `PlayerMovementsController` → `PlayerMovementsService`가 `GameService.findAll()`(한국시리즈 종료 경기)로 시즌 대비 기간을 정하고 → `PLAYER_TRANSACTION_REPOSITORY` 구현체가 기간 시작 550일 전부터의 공시를 한 번에 읽어 → domain `toPlayerMovements()`가 기간 안의 공시를 영입·잔류·이탈 항목으로 바꿈(앞쪽 FA 자격취득은 FA 판단에만 쓰고, 기간 안의 자격취득은 `fa_eligible`로 따로 내려 줌)
- `GET /app-notices/active`는 `AppNoticesController` → `AppNoticesService` → `APP_NOTICE_REPOSITORY` 구현체가 켜진 공지만 읽고 → domain `selectActiveNotice()`가 기간·버전·우선순위로 하나를 고름. 관리자 API(`AdminAppNoticesController`, `AdminAuthGuard`)는 `parseNoticePatch()`로 보낸 필드를 검증하고 `mergeNotice()`로 기존 값과 합쳐 저장
- `POST /app-events`는 앱이 직접 호출하는 쓰기 API입니다. `AppEventsController`가 호출 빈도를 세고 묶음 모양을 본 뒤 → `AppEventsService`가 이벤트별로 형식을 걸러 `APP_METRICS_REPOSITORY` 구현체로 한 번에 insert(`eventId` 충돌은 건너뜀) → 새로 저장된 이벤트만 `AppMetricsCollector`가 메모리에서 1시간 구간별로 합산해 1분마다 집계 테이블에 씀

### 조합 API — Teams / Players / Records / Game Results / Game Summaries

`Teams`/`Records`/`Game Results`/`Game Summaries`는 자체 domain/infrastructure 레이어 없이 다른 모듈의 Service를 조합해 응답을 만듭니다. `Players`만 자체 `PLAYER_REPOSITORY`를 가진 일반적인 조회 모듈입니다.

- `GET /teams`, `GET /teams/:code`: `TeamsService`가 `StandingService`(순위/승패) + `GameService.getRecentForm()`(최근 5경기 폼) + `PlayerService`(로스터, 상세 조회 시)를 조합
- `GET /players`, `GET /players/:id`: `PlayerService` → `PLAYER_REPOSITORY` 구현체가 조회, 시즌 대표 기록은 `SeasonBattingStatService`/`SeasonPitchingStatService`(팀코드+이름 매칭)로 붙임. `GET /players/:id`의 `vsTeamStats`는 `GameStatService.findOpponentBattingSplits()`/`findOpponentPitchingSplits()`가 `game_stats.player_id`로 필터링해 `games` 테이블과 조인, 상대팀(`CASE WHEN gs.team_code = g.home_team_code THEN away ELSE home`)별로 GROUP BY 집계
- `GET /records/batters`, `GET /records/pitchers`: `RecordsService`가 `SeasonBattingStatService`/`SeasonPitchingStatService`로 시즌 집계 리더보드를 만들고, `PlayerService.findAllPlayers()`(팀코드+이름 매칭)로 각 항목에 `playerId`를 붙임
- 리더보드에는 규정 충족 선수만 나온다. 규정 여부는 `/scrape/season-stats`가 저장할 때 순위의 팀 경기 수로 판정한다: 타자 타석 ≥ 팀 경기 수 × 3.1(소수점 버림), 투수 이닝 ≥ 팀 경기 수. 이번에 갱신되지 않은 기존 행도 다시 판정하고, 경기를 치렀는데 0명이면 기존 값을 유지하고 수집 상태에 경고를 남긴다
- `GET /game-results/recent`: `GameResultService`가 `GameService`(해당 날짜 종료 경기 목록) + `GameStatService.findByGameIds()`(경기별 박스스코어)를 조합해 베스트 활약 타자·투수 기록을 계산
- `GET /game-summaries/:gameId`: `GameSummaryService`가 `GameService.findById()`(홈·원정 팀, 없으면 404) → `GameLineScoreService.findByGameId()`(점수표, 없으면 404) → `GameEventService.findByGameId()`(문자중계 이벤트) + `GameStatService.findByGameIds()`(박스스코어 투수 기록, 선수 이름)를 읽고, `application/builders/`의 순수 함수로 득점 장면·투수 등판 상황·대타 결과를 계산

### 스크래핑 API — `POST /scrape/*`

```
ScrapeController (application/scrape.controller.ts)
  → ScrapeService (application/scrape.service.ts)
    → Scraper (infrastructure/scrapers/*.scraper.ts)
        KBO의 내부 API·페이지는 직접 fetch로 요청해 응답을 파싱
        네이버 스포츠 API는 NaverBrowserClient가 헤드리스 Chromium으로 네이버 문서를 연 뒤
        그 페이지 안에서 fetch로 요청 (한 번에 하나씩, 마지막 요청 30초 뒤 브라우저 종료)
      → 파싱 결과를 Game/Standing/GameStat/Player 도메인 엔티티로 변환
        → 각 모듈의 Service.upsert()로 건별 저장 (개별 실패는 warn 로그 후 계속 진행)
    → ScrapeSourceHealthService.log()로 성공/실패·소요시간·저장 건수 기록
```

- `POST /scrape/games`: `GameScraper`가 KBO 스케줄 페이지(`Schedule.aspx`)가 내부적으로 호출하는 `GetScheduleList` 엔드포인트를 정규시즌(`srIdList=0,9,6`)과 포스트시즌(`srIdList=3,4,5,7`) 목록으로 0.5초 간격을 두고 한 번씩 호출해 응답을 파싱 → `GameService.upsertMany()` (진행 중 경기는 네이버 스포츠 API로 실시간 스코어 보정). 포스트시즌 행은 비고 칸의 "WC/준PO/PO/KS N차전"에서 `series`/`seriesGameNumber`를 읽고, 시리즈를 알 수 없는 포스트시즌 행은 건너뜀. 시리즈가 일찍 끝나 열리지 않은 포스트시즌 경기는 `CANCELLED`로 저장한다: KBO가 그 경기를 목록에서 빼면 이번에 받은 달의 저장된 포스트시즌 경기 중 날짜가 지났는데 예정 상태이고 목록에 없는 경기를, 목록에 남아 있으면 날짜가 지났는데 예정 상태이고 네이버 일정에 없는 경기를 취소로 본다
- `POST /scrape/game-previews`: `GamePreviewScraper`가 `GetKboGameList`로 해당 날짜 경기 목록을 받아 경기 전(`GAME_STATE_SC=1`)인 정규시즌(`SR_ID=0`)·포스트시즌(`SR_ID=3,4,5,7`) 경기만 골라, 경기마다 GameCenter 프리뷰 탭이 쓰는 `GetTeamRecord`/`GetPitcherRecordAnalysis`를 호출 → `GamePreviewService.upsertMany()`. 두 엔드포인트는 경기 자신의 `SR_ID`로 요청해 정규시즌 경기는 정규시즌 기록을, 포스트시즌 경기는 그 시리즈 안의 기록만 받는다(KBO가 `srId`를 하나만 받아 포스트시즌 전체 합산은 불가). 시리즈에 아직 등판하지 않은 투수의 기록 항목은 `null`
- `POST /scrape/standings`: `StandingsScraper`가 KBO 팀순위 페이지를 파싱 → `StandingService.upsert()`
- `POST /scrape/game-stats`: `body.gameId`의 경기를 `games`에서 조회(없으면 404)한 뒤 `GameStatsScraper`가 네이버 스포츠 박스스코어(`/schedule/games/{naverGameId}/record`) 응답을 타자/투수로 나눠 파싱 → `GameStatService.upsert()`. 대상 경기가 아직 시작 전이면 응답 자체가 없어 실패로 끝남. 네이버 gameId는 KBO gameId 뒤에 시즌 연도를 붙이고, 포스트시즌은 앞 연도 자리를 시리즈 SR_ID 4자리(WC `4444`, 준PO `3333`, PO `5555`, KS `7777`)로 바꾼 값이다(`/scrape/play-by-play`의 문자중계, `/scrape/games`의 실시간 스코어 보정도 같은 규칙)
- `POST /scrape/game-stats/backfill`: `body.seasonYear`의 `FINISHED` 경기 전체를 조회해 경기당 2초 텀을 두고 순회하며 `/scrape/game-stats`와 동일한 스크랩·저장 로직(`ScrapeService.scrapeAndSaveGameStats()`)을 재사용 — 이미 저장된 경기도 다시 스크랩해 `player_id`/`at_bats_against` 등 이후 추가된 필드를 보강한다. 경기 단위 실패는 warn 로그만 남기고 계속 진행(전체가 실패로 끝나지 않음)
- `POST /scrape/play-by-play`: `body.gameId`의 경기를 `games`에서 조회(없으면 404)한 뒤 한 경기를 아래 순서로 저장한다. 점수표가 있어야 경기 요약이 있다고 보므로(`GET /game-summaries/:gameId`) 점수표를 마지막에 둔다
  1. `GameStatsScraper`가 박스스코어(`/record`)를 받아 `GameStatService.upsertMany()`. 같은 응답의 `scoreBoard`에서 점수표(이닝별 득점, R·H·E·B)도 파싱해 둔다. 투수 행의 `appearanceOrder`는 박스 배열 순서, `pitchCount`는 응답의 `bf`, 이닝은 `"1 ⅓"` 같은 분수 표기를 `"1.1"`로 바꾼다
  2. 0.3초 뒤 `PlayByPlayScraper`가 문자중계(`/relay?inning=N`)를 1회부터 빈 응답이 나올 때까지 0.3초 간격으로 받는다. 타석 결과(득점 없음 `type 13`, 득점 `type 23`)는 `PlateAppearanceService.upsertMany()`로, 경기 이벤트는 `GameEventService.replaceByGameId()`로 경기 단위 교체 저장. 이벤트의 아웃·주자·점수는 그 이벤트를 반영한 뒤의 값이고, 득점 타석은 이어진 주자 이동까지 반영한다. 교체 문구의 선수 이름은 1의 박스스코어로 id를 맞춘다(박스스코어 요청이 실패하면 저장된 `game_stats`로 대신)
  3. 경기가 `FINISHED`이고 1·2가 모두 저장됐을 때만 `GameLineScoreService.upsertMany()`로 점수표를 저장. 이벤트가 하나도 없으면 기존 이벤트를 지우지 않고 점수표도 건너뛴다
- `POST /scrape/play-by-play/backfill`: `body.seasonYear`의 `FINISHED` 경기 전체를 경기당 2초 텀을 두고 순회하며 `/scrape/play-by-play`와 같은 흐름(`ScrapeService.scrapeAndSavePlayByPlay()`)을 실행. 경기 단위 실패는 warn 로그만 남기고 계속 진행
- `POST /scrape/player-movements`: `ScrapeService`를 거치지 않고 `PlayerMovementScrapeService`가 맡는다. `PlayerTransactionScraper`가 KBO 선수 이동 현황 페이지(`Player/Trade.aspx`)의 표를 채우는 `GetTradeList`를 수집 항목(`bdSc` 2·3·5·7~17·21·23·24)마다 차례로 1초 간격, 한 번에 100줄로 호출한다(항목을 비우면 KBO가 오류를 내서 항목마다 요청). 요청이 실패하면 3초 뒤 한 번 더 시도하고, 그래도 실패하면 아무것도 저장하지 않고 `FAILURE`로 남긴다. 날짜·항목·팀(코드)·선수·포지션이 같은 줄은 한 번만 남기고 `PlayerMovementsService.upsertMany()` → 건별 폴백 순으로 저장(같은 줄은 비고·`updated_at`만 덮어씀). 날짜·팀을 읽지 못한 줄은 건너뛰고 warn 로그
- `POST /scrape/roster`: `RosterScraper`가 `Player/Search.aspx` 폼 postback으로 팀별 선수 목록(포지션/등번호/출신교)을 요청·파싱 → `PlayerService.upsert()`. `body.teamCode` 미지정 시 전체 팀 순회

두 백필(`/scrape/game-stats/backfill`, `/scrape/play-by-play/backfill`)을 제외한 나머지 스크래핑 API는 실패하면(빈 결과 포함) `scrape-source-health`에 `FAILURE`로 기록되고 예외가 컨트롤러까지 그대로 전파됩니다(500 응답). 백필은 대상 시즌에 `FINISHED` 경기가 하나도 없을 때만 이렇게 실패하고, 개별 경기 실패는 삼켜서 계속 진행합니다.
