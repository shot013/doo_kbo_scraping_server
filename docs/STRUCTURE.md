# 구조도

이 서버가 무엇과 연결되고, 요청과 데이터가 어떤 순서로 흐르는지 그림으로 정리한 문서입니다. 계층 규칙과 새 모듈 추가 절차는 [ARCHITECTURE.md](./ARCHITECTURE.md), API별 상세 호출 경로는 [README의 API 호출 플로우](../README.md#api-호출-플로우), 배포 명령은 [DEPLOY_RUNBOOK.md](./DEPLOY_RUNBOOK.md)에 있습니다.

구조가 바뀌는 PR(모듈 추가·삭제, 외부 연결, 데이터 흐름, 배포 절차 변경)은 같은 PR에서 이 문서를 고칩니다.

## 1. 전체 구성

앱과 관리자 웹은 서버 하나를 씁니다. 이미 설치된 구버전 앱은 서버 주소(3651 포트)로 바로 붙고, 관리자 웹과 새 버전 앱은 HTTPS를 위해 CloudFront를 거칩니다. 서버는 KBO 사이트와 네이버 스포츠에서 데이터를 모아 Postgres에 저장하고, 앱 요청에는 저장된 데이터만 돌려줍니다.

```mermaid
flowchart LR
  subgraph Clients["사용자"]
    OLDAPP["직관 앱 구버전<br/>(Flutter)"]
    NEWAPP["직관 앱 새 버전<br/>(Flutter, 2.0.1~)"]
    ADMIN["관리자 웹<br/>(React, GitHub Pages)"]
  end

  CF["CloudFront<br/>HTTPS · 캐시 없음<br/>원본 헤더 X-Origin-Verify"]

  subgraph EC2["AWS EC2 · docker compose"]
    APPSRV["Nest.js 서버 :3651"]
    PG[("PostgreSQL 16")]
  end

  subgraph Sources["스크래핑 대상"]
    KBO["KBO 공식 사이트<br/>일정 · 순위 · 로스터 · 시즌 기록 · 프리뷰 · 선수 이동"]
    NAVER["네이버 스포츠 API<br/>박스스코어 · 문자중계 · 실시간 스코어"]
  end

  SENTRY["Sentry"]

  OLDAPP -- "HTTP :3651" --> APPSRV
  NEWAPP -- "HTTPS" --> CF
  ADMIN -- "HTTPS + 로그인 토큰" --> CF
  CF -- "HTTP :3651" --> APPSRV
  APPSRV --> PG
  APPSRV -- "fetch · Cheerio" --> KBO
  APPSRV -- "헤드리스 Chromium" --> NAVER
  APPSRV -.->|"예외"| SENTRY
```

## 2. 모듈 구성

`src/modules/` 아래 모듈을 역할별로 묶은 그림입니다. 화살표는 "이 모듈의 service를 가져다 쓴다"는 뜻입니다. 모듈 안의 `domain` / `infrastructure` / `application` 계층은 [ARCHITECTURE.md](./ARCHITECTURE.md)를 봅니다.

```mermaid
flowchart TB
  subgraph Collect["수집"]
    SCRAPE["scrape<br/>스케줄러 + 스크래퍼<br/>/admin/scrape/status"]
  end

  subgraph Data["데이터 (테이블을 가진 모듈)"]
    GAME["game<br/>+ 현재 시즌 판단(SeasonService)"]
    STATS["game-stats"]
    STAND["standings"]
    PLAYERS["players"]
    PA["plate-appearances"]
    SEASON["season-stats"]
    PREVIEW["game-preview"]
    EVENTS["game-events"]
    LINE["game-line-scores"]
    HEALTH["scrape-source-health<br/>스크랩 실행 기록"]
    NOTICE["app-notices<br/>진입 차단 공지<br/>앱 조회 + /admin/app-notices"]
    PMOVE["player-movements<br/>전력 보강 현황<br/>KBO 선수 이동 공시 + 앱 조회"]
    ASK["ask-record<br/>기록 질문 POST /ask-record<br/>질문 기록·채점 표 + 읽기 전용 계정"]
  end

  subgraph Combine["조합 (테이블 없음)"]
    TEAMS["teams"]
    RECORDS["records"]
    RESULTS["game-results"]
    SUMMARY["game-summaries"]
  end

  subgraph Admin["관리자"]
    AUTH["admin-auth<br/>로그인 · 가드"]
    METRICS["server-metrics<br/>요청 지표 수집"]
    APPM["app-metrics<br/>앱 지표 수집 POST /app-events"]
    DBM["db-metrics<br/>DB 쿼리 지표 수집"]
    AMET["admin-metrics<br/>/admin 조회 API"]
  end

  SCRAPE --> GAME & STATS & STAND & PLAYERS & PA & SEASON & PREVIEW & EVENTS & LINE
  SCRAPE --> HEALTH & PMOVE
  PMOVE -.->|"시즌 대비 기간"| GAME
  TEAMS --> STAND & GAME & PLAYERS
  RECORDS --> SEASON & PLAYERS & GAME
  STAND & SEASON & PLAYERS -.->|"현재 시즌"| GAME
  RESULTS --> GAME & STATS
  SUMMARY --> GAME & STATS & EVENTS & LINE
  AMET --> METRICS & HEALTH & DBM & APPM & ASK
  AUTH -.->|"가드"| SCRAPE & HEALTH & AMET & NOTICE
```

`example`은 새 모듈을 만들 때 복사하는 템플릿이라 그림에서 뺐습니다. `server-metrics`는 엔드포인트가 없고 모든 요청에 붙는 미들웨어로 동작합니다. `db-metrics`도 엔드포인트가 없고 매시 정각에 DB 통계를 읽는 예약 작업으로 동작합니다. `app-metrics`는 앱이 보내는 이벤트를 받는 공개 API 하나만 있고, 조회는 `admin-metrics`가 맡습니다. 예외로 지금 기준 수집 상태 `GET /admin/scrape/status`(멈춤·연속 실패 판단, KAN-94)는 스케줄러와 같은 회차 상수를 써야 해서 `scrape` 모듈에 있고, `scrape-source-health`의 실행 기록과 `game`의 경기·`SeasonService`를 읽습니다. `player-movements`는 KBO 선수 이동 공시를 저장하고 앱에 전력 보강 현황을 내려 주며, "N 시즌 대비" 기간을 한국시리즈 결과로 정하려고 `game`의 경기와 `SeasonService`를 읽습니다(KAN-113). `ask-record`는 다른 모듈의 service를 쓰지 않고, 모델이 쓴 SQL을 읽기 전용 DB 계정으로 직접 실행해 `season-stats`·`standings`·`game`·`players`의 표를 읽습니다(4.9, KAN-164). 관리자가 질문을 보고 채점하는 `/admin/ask-record/*`는 `admin-metrics`가 받아 `ask-record`의 service를 부릅니다(KAN-187). `app-notices`는 다른 데이터 모듈과 의존이 없고, 앱용 조회 API와 관리자용 관리 API를 한 모듈에 둡니다(관리 API에만 가드). `seasonYear`를 생략한 조회 API와 수집 크론은 `game`의 `SeasonService`로 현재 시즌을 정합니다(경기 일정의 정규시즌 개막일 기준, KAN-80). 점선은 이 의존입니다.

## 3. 폴더 구조

```
src/
  main.ts                 # 부트스트랩: CORS(관리자 웹 주소), 종료 시 지표 저장
  instrument.ts           # Sentry 초기화
  app.module.ts           # 모듈 등록만
  common/
    database/             # TypeORM 연결 설정
    http/                 # 쿼리 검증, 접속 정보(직접/CloudFront 판별), 호출 빈도 제한기
    kbo/                  # 팀 코드표, 이닝 계산, KST 날짜·경기일, 시즌 달력(현재 시즌 판단 규칙)
    pagination/           # 목록 응답 { data, total, page, limit, totalPages }
  database/
    data-source.ts        # 마이그레이션 CLI용
    migrations/           # 스키마 변경 이력 (배포 때 자동 실행)
  modules/                # 2장의 모듈. 각 모듈은 domain / infrastructure / application
scripts/                  # 서버에서 실행하는 배포·상태 조회·관리자 설정 스크립트
eval/ask-record/          # 기록 질문 모델 비교 시험(정답 질문 세트, 실행기). 서버 빌드에 들어가지 않음
.github/workflows/        # CI, 배포, Server Status, Admin Setup
docs/                     # 이 문서, 아키텍처, 배포 문서
```

## 4. 주요 데이터 흐름

### 4.1 스크래핑 실행

정해진 시각에 스케줄러가 스크래퍼를 부르고, 결과를 각 데이터 모듈에 저장한 뒤 성공·실패를 기록합니다. 운영자의 수동 실행과 백필도 같은 흐름이지만, 서버 안에서 운영 키(`X-Admin-Key`)를 붙여 호출해야 합니다.

```mermaid
sequenceDiagram
  participant Cron as ScrapeScheduler<br/>(KST cron)
  participant Ops as 운영자<br/>(서버 안 curl + X-Admin-Key)
  participant Svc as ScrapeService
  participant Src as KBO / 네이버
  participant Mod as 데이터 모듈 service
  participant H as scrape-source-health
  participant DB as Postgres

  alt 자동
    Cron->>Svc: scrapeGames() 등 (매시 정각, 09시 프리뷰, 9시 30분~21시 30분 매시 선수 이동, 18시 로스터)
  else 수동 · 백필
    Ops->>Svc: POST /scrape/* (가드 통과 후)
  end
  Svc->>Src: 요청 (15초 타임아웃, 요청 사이 딜레이)
  Src-->>Svc: HTML / JSON
  Svc->>Mod: upsert / upsertMany
  Mod->>DB: 저장
  Svc->>H: log(성공·실패, 소요 시간, 저장 건수)
  H->>DB: scrape_source_health 한 줄
```

### 4.2 앱의 조회

앱 요청은 외부 사이트로 나가지 않고 DB에 저장된 데이터만 읽습니다. 순위·팀·기록·경기 요약은 5분 동안 메모리에 캐시합니다. 앱이 쓰는 조회 API는 로그인 없이 열려 있습니다.

```mermaid
flowchart LR
  APP["앱"] -- "GET /games · /standings · /teams<br/>/players · /records · /game-summaries …" --> CTRL["Controller"]
  CTRL --> CACHE{"캐시 있음?"}
  CACHE -- "예" --> APP
  CACHE -- "아니오" --> SVC["Service<br/>(조합 모듈은 여러 service 호출)"]
  SVC --> REPO["Repository"] --> DB[("Postgres")]
```

### 4.3 서버 지표 수집

모든 요청이 끝날 때 미들웨어가 메서드, 라우트 패턴(`/games/:id`), 상태 코드, 걸린 시간, 접속 경로를 메모리에 1시간 단위로 더해 둡니다. 1분마다 한 번에 DB에 쓰므로 요청마다 DB를 쓰지 않습니다. 매일 새벽에 오래된 기록을 줄입니다.

```mermaid
flowchart LR
  REQ["모든 요청<br/>(OPTIONS 제외)"] --> MW["RequestMetricsMiddleware<br/>응답 끝날 때 기록"]
  ERR["ErrorMessageInterceptor<br/>예외 메시지 보관"] -.-> MW
  MW --> COL["RequestMetricsCollector<br/>메모리: 1시간 구간 × 라우트 × 상태 × 경로"]
  COL -- "1분마다 upsert" --> RM[("request_metrics")]
  COL -- "5xx만" --> EL[("server_error_logs")]
  RET["매일 04:30 KST"] -- "90일 지난 1시간 집계 → 하루 단위" --> RM
  RET -- "30일 지난 5xx 삭제" --> EL
```

CloudFront가 붙여 주는 `X-Origin-Verify` 값이 서버 `.env`의 값과 같을 때만 "CloudFront 경유"로 셉니다. 직접 접속하는 쪽이 헤더를 꾸며도 속지 않습니다.

### 4.4 앱 지표 수집

새 버전 앱은 시작, 화면 진입, 버튼 같은 액션, 오류를 기기에 모았다가 묶어서(최대 100개) CloudFront를 거쳐 보냅니다. 서버는 이벤트를 하나씩 검사해 틀린 것만 빼고 저장하고, 같은 이벤트가 다시 와도(`eventId`) 한 번만 셉니다. 원본은 90일 두고, 화면에 보일 숫자는 메모리에서 1시간 단위로 더해 1분마다 집계 테이블에 씁니다. 사용자 수는 앱이 처음 실행될 때 만든 임의 ID(`installId`)로 세고, 개인 정보는 받지 않습니다.

```mermaid
flowchart LR
  APP["새 버전 앱"] -- "POST /app-events<br/>{events: [...]}" --> CF["CloudFront"] --> CTRL["AppEventsController<br/>IP 1분 120회 · 설치 1분 20회 제한"]
  CTRL --> SVC["AppEventsService<br/>이벤트별 형식 검사"]
  SVC -- "eventId가 처음인 것만" --> EV[("app_events<br/>원본 90일")]
  SVC -- "새로 저장된 이벤트" --> COL["AppMetricsCollector<br/>메모리: 1시간 × 종류 × 이름 × 화면 × 버전"]
  COL -- "1분마다 upsert" --> AM[("app_event_metrics")]
  COL -- "날짜별 설치" --> DI[("app_daily_installs<br/>계속 보관")]
  RET["매일 04:40 KST"] -- "90일 지난 1시간 집계 → 하루 단위" --> AM
  RET -- "90일 지난 원본 삭제" --> EV
  CTRL -. "202 {accepted, duplicated, rejected}" .-> APP
```

앱은 2xx를 받으면 묶음을 지우고, 429·5xx·네트워크 오류면 나중에 다시 보내며, 그 밖의 4xx면 버립니다.

### 4.5 관리자 로그인과 지표 조회

관리자 웹은 로그인해서 받은 토큰을 붙여 `/admin/*`을 부릅니다. 조회 API는 집계 테이블과 스크랩 실행 기록을 읽고, 앱 화면의 사용자 수와 오류 목록, 사용자 목록과 한 사용자(설치)의 기록만 앱 이벤트 원본과 날짜별 설치에서 읽습니다. 한 사용자의 기록은 최근 90일 원본을 최신순으로 100개씩 끊어 돌려주고, 오류에서 열면 그 오류가 있는 자리부터 줍니다. 서버 지표는 모든 요청을 그대로 모아 두고, 조회할 때 `scope=app`(기본)이면 관리자 API·앱 지표 전송·운영 API·없는 주소를 빼고 앱 API만 셉니다. 무엇을 뺄지는 `server-metrics`의 분류 규칙 한 곳에서 정합니다.

```mermaid
sequenceDiagram
  participant W as 관리자 웹
  participant CF as CloudFront
  participant A as admin-auth
  participant M as admin-metrics
  participant SM as server-metrics
  participant SH as scrape-source-health
  participant AP as app-metrics
  participant DB as Postgres

  W->>CF: POST /admin/auth/login {username, password}
  CF->>A: 그대로 전달
  A->>A: .env의 아이디·비밀번호 해시와 비교<br/>(같은 IP 10분 5회 실패 시 10분 잠금)
  A-->>W: accessToken (12시간)
  W->>CF: GET /admin/server/endpoints 등<br/>Authorization: Bearer 토큰
  CF->>M: 전달 (가드가 토큰 확인)
  M->>SM: 기간별 합계·추이·5xx 목록<br/>(scope=app이면 앱 API만)
  SM->>DB: request_metrics, server_error_logs
  M->>SH: 소스별 실행 수·실패·소요 시간
  SH->>DB: scrape_source_health
  M->>AP: /admin/app/* 순위·추이·사용자 수·오류<br/>사용자 목록·한 사용자의 기록(installs)
  AP->>DB: app_event_metrics, app_daily_installs, app_events
  M->>DBM: 쿼리별 호출·실행 시간 (GET /admin/db/*)
  DBM->>DB: db_query_metrics, db_queries
  M-->>W: JSON
```

### 4.6 진입 차단 공지

관리자가 관리자 웹에서 공지(점검, 강제 업데이트, 그 외)를 등록하고 켜면, 앱이 열릴 때마다 부르는 조회 API가 지금 띄울 공지 하나를 정해 돌려줍니다. 서버는 이 응답을 캐시하지 않아서 켜고 끈 결과가 다음 앱 실행부터 바로 반영됩니다. 앱은 공지를 받으면 닫을 수 없는 팝업을 띄웁니다.

```mermaid
sequenceDiagram
  participant W as 관리자 웹
  participant APP as 직관 앱
  participant N as app-notices
  participant DB as Postgres

  W->>N: POST /admin/app-notices (등록·수정·켜기·끄기·삭제)<br/>Authorization: Bearer 토큰
  N->>N: 입력 검증 (제목 30자, 내용 300자,<br/>종료 > 시작, 강제 업데이트는 최소 버전)
  N->>DB: app_notices 저장
  APP->>N: GET /app-notices/active?platform&appVersion
  N->>DB: 켜진 공지만 읽기
  N->>N: 노출 기간 안인지, 강제 업데이트는 앱 버전 < 최소 버전인지<br/>겹치면 점검 > 강제 업데이트 > 그 외, 같은 종류는 최근 수정
  N-->>APP: { notice } 또는 { notice: null } (Cache-Control: no-store)
```

### 4.7 전력 보강 현황

낮과 저녁(9시 30분~21시 30분)에 한 시간마다 KBO 선수 이동 현황 표를 항목별로 받아, 공시 한 줄을 그대로 `player_transactions`에 저장합니다. 같은 줄은 한 번만 남습니다. 앱이 조회하면 그때 "N 시즌 대비" 기간(직전 시즌 한국시리즈 다음 날부터)을 정하고, 공시를 영입·잔류·이탈로 바꿔 돌려줍니다. 2026-12부터는 소속선수 추가 등록, 임의해지 복귀, 치료·재활 명단까지 모든 이동 종류를 받습니다(KAN-123). FA 계약이 잔류인지 이적인지는 그 선수의 FA 자격취득 공시 팀과 맞춰 정하므로, 원본을 저장하고 조회 때 계산합니다.

```mermaid
sequenceDiagram
  participant Cron as ScrapeScheduler<br/>(9:30~21:30 매시 30분 KST)
  participant S as PlayerMovementScrapeService
  participant KBO as KBO GetTradeList
  participant M as player-movements
  participant G as game
  participant DB as Postgres
  participant APP as 직관 앱

  Cron->>S: scrape()
  loop 수집 항목 17개 (1초 간격, 실패 시 한 번 더)
    S->>KBO: POST bdSc=항목, 올해(1월은 지난해도)
    KBO-->>S: 날짜 · 항목 · 팀 · 선수(포지션) · 비고
  end
  S->>M: upsertMany (날짜·항목·팀·선수·포지션이 같으면 덮어씀)
  M->>DB: player_transactions
  APP->>M: GET /player-movements?seasonYear
  M->>G: 한국시리즈 종료 경기 → 기간 from~to
  M->>DB: 기간 시작 550일 전부터 공시 읽기
  M->>M: 트레이드·보상선수·2차 드래프트 → 받은 구단 영입 + 보낸 구단 이탈<br/>FA 계약 → 자격취득 팀과 같으면 잔류, 다르면 영입 + 이탈<br/>등록·복귀 → 영입, 방출·군 입대 → 이탈, 치료·재활 → 이탈(수에는 안 셈)<br/>FA 자격취득 → 따로 보임(수에는 안 셈)
  M-->>APP: { seasonYear, from, to, lastScrapedAt, movements }
```

### 4.8 DB 쿼리 지표 수집

Postgres가 쿼리 모양별(값을 `$1`로 바꾼 SQL)로 호출 수와 실행 시간을 스스로 세게 하고(`pg_stat_statements`), 서버가 매시 정각에 그 값을 읽어 직전 1시간 몫으로 저장한 뒤 셈을 0으로 되돌립니다. 그래서 한 시간에 쿼리마다 한 줄만 쌓이고, 그 시간의 최대 실행 시간도 정확히 남습니다. 같은 SQL 문장은 따로 한 번만 저장합니다. DB 지표 자신의 저장·조회 쿼리와 시스템 카탈로그·시퀀스 조회(배포 백업), 마이그레이션 러너의 기록 테이블 조회는 앱 기능이 아니라서 저장하지 않고 조회에서도 뺍니다.

```mermaid
flowchart LR
  APPQ["앱 조회 · 스크래핑 · 지표 저장이<br/>실행한 모든 쿼리"] --> PSS[("pg_stat_statements<br/>Postgres 안의 쿼리별 합계<br/>최대 500종")]
  CRON["DbMetricsCollector<br/>매시 정각 KST"] -- "읽기 → 비우기" --> PSS
  CRON -- "직전 1시간 구간<br/>(앱 쿼리만)" --> QM[("db_query_metrics<br/>시간 × 쿼리")]
  CRON -- "SQL 문장" --> DQ[("db_queries")]
  RET2["매일 04:40 KST"] -- "30일 지난 1시간 집계 → 하루 단위" --> QM
```

`pg_stat_statements`는 Postgres가 켤 때만 불러오는 확장이라, 설정을 처음 넣는 배포에서 DB가 한 번 재시작됩니다(5장의 "postgres 설정 반영"). 설정이 없으면 수집만 건너뛰고 앱은 그대로 동작합니다.

### 4.9 기록 질문

앱에서 말로 물은 질문을 SQL로 바꿔 답합니다. SQL은 사용자 데스크탑의 로컬 모델이 먼저 쓰고, 3초 안에 답이 없으면 Claude Haiku, 그다음 Claude Sonnet이 씁니다(Claude 키를 넣지 않으면 로컬 모델만 15초까지 기다립니다). 모델이 쓴 SQL은 검사를 거쳐 허용 표 여섯 개만 읽을 수 있는 읽기 전용 계정으로 2초 안에 실행하고, 결과 표를 보고 Haiku가 한두 문장 답을 씁니다(키가 없으면 정해 둔 기본 문장). 질문과 결과는 90일 보관하고, 같은 질문은 5분 동안 저장해 둔 답을 줍니다.

```mermaid
flowchart LR
  APP["직관 앱<br/>POST /ask-record"] --> LIM["횟수 제한<br/>지금은 끔 (.env로 IP 1분 · 설치 하루 · 전체 하루 한도를 켤 수 있음)"]
  LIM --> CACHE{"5분 안에<br/>같은 질문?"}
  CACHE -- "예" --> OUT
  CACHE -- "아니오" --> WRITE["SQL 작성<br/>로컬 모델(맥, SSH 터널) → Haiku → Sonnet"]
  WRITE --> GUARD["검사<br/>SELECT 한 문장 · 허용 표 6개"]
  GUARD --> RO[("읽기 전용 계정 ask_record_reader<br/>READ ONLY · 2초 · 11행")]
  RO --> TABLE["근거 표 · 기준 글자"]
  TABLE --> ANS["답 문장<br/>Haiku"]
  ANS --> OUT["응답<br/>답 · 범위 밖 · 기록 없음"]
  LIM & OUT -. "기록" .-> LOG[("ask_record_questions<br/>90일")]
```

허용 표는 `season_batting_stats`, `season_pitching_stats`, `standings`, `games`, `players`, `player_moves`이고, 질문 기록·지표·공지 표는 읽기 전용 계정에 권한이 없습니다. `players`와 `player_moves`는 `ask_record` 스키마의 뷰입니다. KBO 선수 명단은 트레이드·FA 이적이 공시된 뒤에도 몇 주씩 옛 팀으로 남아서, `players` 뷰는 최근 이적 공시가 있으면 새 팀으로 바꿔 보여 주고, `player_moves` 뷰는 선수 이동 공시에 이전 팀과 새 팀을 붙입니다. 로컬 모델은 사용자 맥(Ollama)에서 돌고, 맥이 운영 서버로 연 SSH 역방향 터널(서버 docker0 주소의 11434 포트)로만 연결되며 DB에는 닿지 않습니다. Anthropic 키가 없으면 Haiku·Sonnet 단계는 건너뜁니다.

관리자는 관리자 웹에서 질문과 답을 보고 맞음·틀림·모르겠음으로 채점합니다(KAN-187). 앱에 보인 표는 저장하지 않으므로, 질문을 열 때 저장된 SQL을 질문 때와 같은 검사와 읽기 전용 계정으로 다시 실행해 보여 줍니다. 채점은 질문 글과 설치 id 없이 다른 표에 두어, 질문이 90일 뒤 지워져도 모델별 오답률이 남습니다.

```mermaid
flowchart LR
  W["관리자 웹<br/>앱 > AI 질문"] -->|"/admin/ask-record/*<br/>관리자 로그인"| AC["admin-metrics<br/>컨트롤러"]
  AC --> GS["ask-record<br/>AskGradingService"]
  GS -->|"목록 · 개수 · 상세"| Q[("ask_record_questions<br/>90일")]
  GS -->|"저장된 SQL 다시 실행"| RO2[("읽기 전용 계정<br/>READ ONLY · 2초")]
  GS -->|"채점 저장 · 모델별 합계"| G[("ask_record_grades<br/>계속 보관")]
```

### 4.10 선수 상세

앱의 선수 상세(`GET /players/:id`)는 출처가 다른 기록을 한 응답으로 모읍니다. 위쪽 시즌 기록은 KBO가 공식으로 매긴 시즌 누적 값이고, 구단별 기록과 월별 그래프 값(KAN-176)은 경기별 기록(`game_stats`)을 선수 번호로 직접 더한 값입니다. 월별 값은 정규시즌 경기를 경기 날짜의 달로 묶은 뒤 3~4월, 5월, 6월, 7월, 8월, 9~10월 여섯 칸으로 다시 묶습니다. 시즌을 고르지 않으면 다른 조회처럼 현재 시즌(정규시즌 개막 7일 전에 새 시즌으로 넘어감)을 씁니다.

```mermaid
flowchart LR
  APP["앱 선수 상세"] -->|"GET /players/:id"| CTRL["PlayerController"]
  CTRL --> SVC["PlayerService"]
  SVC -->|"시즌 기록 (팀+이름 매칭)"| SEASON["season-stats<br/>KBO 시즌 누적"]
  SVC -->|"구단별 · 월별 (선수 번호)"| STATS["game-stats<br/>경기별 기록 + games"]
  SVC -->|"상대 투수·타자별"| PA["plate-appearances<br/>타석 기록"]
  STATS -->|"달별 합계"| SPLIT["monthly-split<br/>여섯 칸 묶기 · 타율 · 평균자책 · 표본 적음"]
  SPLIT --> SVC
```

## 5. 빌드와 배포

PR은 `develop`으로 합치고 이때는 CI 없이 로컬 검증과 리뷰어 검토만 거칩니다. 릴리스는 `develop`에서 `main`으로 합칩니다. `main`에 합쳐지면 검사를 다시 돌린 뒤 GitHub Actions가 SSH로 서버에서 배포 스크립트를 실행합니다. 서버 접속은 GitHub Actions로만 합니다.

```mermaid
flowchart LR
  PR["기능 PR → develop"] --> REVIEW["로컬 /verify + nest-reviewer<br/>CI 없이 스쿼시 머지"]
  REL["릴리스 PR<br/>develop → main"] --> CI["CI<br/>포맷 → 린트 → 테스트"]
  REL --> DEPLOY["Deploy 워크플로<br/>CI 재실행"]
  DEPLOY -- "SSH (러너 IP만 잠깐 허용)" --> SH["scripts/deploy.sh (EC2)"]
  SH --> S1["사전 점검<br/>백필 중이면 중단"] --> S2["main 가져오기"] --> S3["DB 백업"] --> S4["이미지 빌드<br/>app · migrate"] --> S4B["postgres 설정 반영<br/>바뀐 경우만 DB 재시작"] --> S5["마이그레이션"] --> S6["app 재기동"] --> S7["헬스체크<br/>/games 200"]
```

| 워크플로 | 언제 | 하는 일 |
| --- | --- | --- |
| CI | `main`으로의 PR과 `main` push | 포맷, 린트, 테스트 |
| Deploy | `main` push, 수동 | CI 후 서버 배포 (위 그림) |
| Server Status | 수동 | 서버 상태 읽기 전용 조회 |
| Admin Setup | 수동 | 관리자 계정·CloudFront 헤더 값을 서버 `.env`에 넣고 app 재기동 |
