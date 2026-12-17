# 운영 배포 런북

운영 서버에 배포하고, 배포 결과와 서버 상태를 확인하고, 문제가 생겼을 때 대처하는 절차입니다. 각 단계는 **명령 → 확인 기준 → 실패 시 대처** 순서로 적었습니다. 구조와 배경 설명은 [`DEPLOYMENT.md`](./DEPLOYMENT.md) 8장을 봅니다.

## 0. 전제

- 운영 서버: EC2(Ubuntu) 한 대, `~/doo_kbo_scraping_server`에서 `docker-compose.prod.yml`로 `app`·`postgres`·`migrate`를 띄웁니다. API 포트 3651.
- 서버 접속은 GitHub Actions로만 합니다. PC가 꺼져 있어도 휴대폰의 GitHub 앱/웹이나 `gh api`로 전부 할 수 있습니다.
- 사람의 승인이 필요한 작업: `main` 병합(= 배포), 강제 배포, 마이그레이션 되돌리기, DB 복구, 백필/스크래핑 POST 등 운영 데이터를 바꾸는 모든 작업.
- 승인 없이 해도 되는 작업: 상태 조회, 로그 확인, DB `SELECT`, `GET` 요청 같은 읽기 전용 조회.
- 서버 로그 시각은 UTC입니다 (KST = UTC+9).
- 운영 API(`POST /scrape/*`, `GET /scrape-source-health`)와 `/admin/*`는 잠겨 있습니다. 서버 안에서 호출할 때는 `.env`의 `ADMIN_API_KEY`를 `X-Admin-Key` 헤더로 보냅니다 (7.3). 앱이 쓰는 조회 API와 `POST /app-events`(앱 지표 수집)는 잠그지 않았습니다.
- 주소: 앱 구버전은 `http://<EC2 탄력적 IP>:3651`(직접), 관리자 웹과 새 버전 앱은 `https://<CloudFront 배포 도메인>`(9.5)을 씁니다. 두 길 모두 계속 열어 둡니다. 실제 값은 저장소 밖 운영 메모에 두고, 배포 워크플로는 시크릿 `EC2_HOST`를 씁니다.
- 스케줄: 경기·시즌 기록 수집은 매시 정각 17:00–01:00 KST, 로스터 수집은 매일 18:00 KST.

아래 `gh api` 명령의 `REPO`는 `shot013/doo_kbo_scraping_server`입니다.

## 1. 배포 준비

1. 배포할 PR이 모두 `develop`에 squash merge 됐는지 확인합니다.
   ```
   git fetch origin
   git log --oneline origin/main..origin/develop
   ```
   - 확인 기준: 배포하려는 커밋만 보이고, 의도하지 않은 커밋이 없습니다.
2. `develop`에는 CI가 돌지 않습니다(기능 PR은 리뷰어 검토로 머지). 검사 결과는 2장의 릴리스 PR CI에서 처음 확인하므로, 실패하면 병합하지 않고 `develop`에서 고칩니다.
3. 새 마이그레이션이 있는지 확인합니다.
   ```
   git diff --stat origin/main origin/develop -- src/database/migrations
   ```
   - 있으면 사람에게 "마이그레이션 포함"을 알리고 승인을 받습니다. 배포 스크립트가 자동으로 실행합니다.
4. 서버에서 백필이 돌고 있지 않은지 확인합니다 (7장 Server Status의 `backfill` 항목). 백필은 수 시간 걸리는 단일 HTTP 요청이라 배포로 app이 재기동되면 끊깁니다.
   - 돌고 있으면: 끝날 때까지 기다리거나, 끊어도 되는지 사람에게 묻습니다. 배포 스크립트도 이 경우 중단합니다.
5. 가능하면 정각 수집(17:00–01:00 KST 매시 정각) 직전·직후를 피합니다.
6. `postgres` 설정이 바뀌는지 확인합니다.
   ```
   git diff origin/main origin/develop -- docker-compose.prod.yml
   ```
   - `postgres` 서비스(`command`, `image` 등)가 바뀌면 배포 스크립트의 `postgres 설정 반영` 단계에서 **DB가 재시작**됩니다(수 초간 앱 조회와 수집이 실패). 사람에게 "DB 재시작 포함"을 알리고 승인을 받아, 경기가 없는 시간에 배포합니다. 확인은 9.6.

## 2. 릴리스 PR 병합 (승인 필요)

1. `develop` → `main` PR을 만듭니다. 제목 예: `release: <요약>`. 본문에 포함된 PR 번호와 마이그레이션 유무를 적습니다.
   ```
   gh api repos/REPO/pulls -f base=main -f head=develop -f title="release: ..." -f body="..."
   ```
   웹에서는 `https://github.com/shot013/doo_kbo_scraping_server/compare/main...develop?expand=1`.
2. PR의 CI가 초록이 될 때까지 기다립니다.
3. **merge commit**으로 병합합니다 (squash 금지: `develop`과 `main` 히스토리가 갈라집니다).
   ```
   gh api -X PUT repos/REPO/pulls/<번호>/merge -f merge_method=merge
   ```
   - 확인 기준: `"merged": true`.

병합하면 `Deploy` 워크플로가 자동으로 시작합니다.

## 3. 배포 진행 확인

1. Deploy 실행을 찾습니다.
   ```
   gh api "repos/REPO/actions/runs?branch=main&event=push&per_page=1" --jq '.workflow_runs[0] | [.id, .status, .conclusion] | @tsv'
   ```
2. 끝날 때까지 기다립니다 (보통 5–10분, CI 포함). 끝나면 로그를 봅니다.
   ```
   gh api repos/REPO/actions/runs/<run_id>/jobs --jq '.jobs[] | [.id, .name, .conclusion] | @tsv'
   gh api repos/REPO/actions/jobs/<deploy job_id>/logs
   ```
3. 로그에서 아래가 **모두** 있어야 성공입니다. 워크플로가 초록이어도 하나라도 없으면 실패로 봅니다 (8장 "초록인데 로그가 끊김").

   | 로그 | 의미 |
   | --- | --- |
   | `HEAD: <이전> -> <새 커밋>` | 서버가 새 `main`을 받음 |
   | `/home/ubuntu/backups/db_<시각>_<이전 커밋>.sql.gz` (MB 단위 크기) | DB 백업 완료 |
   | `postgres 설정 반영` 다음 줄에 `Running`(그대로) 또는 `Recreated`·`Started`(DB 재시작) | postgres 설정 단계 통과 |
   | `No migrations are pending` 또는 `Migration ... has been executed successfully` | 마이그레이션 단계 통과 |
   | `http://localhost:3651/games?limit=1 -> 200` | 서버 내부 헬스체크 |
   | `배포 완료: <이전> -> <새 커밋>` | 스크립트 끝까지 실행 |
   | `http://<EC2_HOST>:3651/games?limit=1 -> 200` (Check from outside) | 외부 접근 |

4. 실패하면 8장 표에서 증상을 찾습니다. 헬스체크 실패면 로그 끝에 app 로그 100줄이 있습니다.

## 4. 배포 후 검증

1. Server Status를 실행합니다 (7.1). 확인 기준: 배포 커밋이 새 커밋, `app`·`postgres`가 `Up`, `/games` 200, 최근 3시간 에러 로그에 새 에러 없음.
2. 배포한 변경을 직접 확인합니다. 읽기 전용 조회(7.2)로 해당 테이블 `SELECT`, 해당 API `GET`, 다음 정각 수집 뒤 관련 로그를 봅니다.
3. 결과를 요청한 쪽(사람, 관련 작업자)에 알립니다: 이전 → 새 커밋, 백업 파일명, 마이그레이션 유무, 헬스체크 결과, 기능 확인 결과.

## 5. 수동 배포 / 강제 배포 (승인 필요)

- 같은 `main`을 다시 배포: Actions → **Deploy** → Run workflow (branch `main`), 또는
  ```
  gh api -X POST repos/REPO/actions/workflows/deploy.yaml/dispatches -f ref=main
  ```
- 백필이 돌고 있어도 배포 (백필이 끊김): `force`를 켭니다.
  ```
  gh api -X POST repos/REPO/actions/workflows/deploy.yaml/dispatches -f ref=main -F 'inputs[force]=true'
  ```
- Actions를 못 쓸 때 PC에서 직접: `ssh -i <pem> ubuntu@<EC2_HOST> 'bash -s' < scripts/deploy.sh`

## 6. 롤백 (승인 필요)

자동 롤백은 없습니다. 서버에 접속할 수 있는 PC(또는 임시 워크플로)에서 실행합니다. `C="docker compose -f docker-compose.prod.yml"`.

1. 코드만 되돌리기 (마이그레이션 없음):
   ```
   cd ~/doo_kbo_scraping_server
   git checkout <이전 커밋>
   $C build app migrate && $C up -d app
   curl -s -o /dev/null -w '%{http_code}\n' 'http://localhost:3651/games?limit=1'   # 200
   ```
   이후 원인 수정을 `develop` → `main`으로 다시 배포하면 스크립트가 `main`으로 돌아옵니다.
   되돌린 커밋의 `docker-compose.prod.yml`에서 `postgres` 설정이 다르면 `$C up -d postgres`로 반영해야 하고 이때 DB가 재시작됩니다. 반영하지 않아도 app은 동작합니다(예: `pg_stat_statements`가 계속 켜져 있을 뿐).
2. 마이그레이션도 되돌리기 (코드를 되돌리기 **전에**, 되돌릴 개수만큼):
   ```
   $C run --rm migrate npm run migration:revert
   ```
3. 데이터 복구 (최후 수단, 백업 시점 이후 수집분은 다시 수집 필요):
   ```
   ls -lt ~/backups/
   gunzip -c ~/backups/<파일> | $C exec -T postgres sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB"'
   ```

## 7. 읽기 전용 조회 (승인 불필요)

### 7.1 Server Status

Actions → **Server Status** → Run workflow (branch `main`), 또는
```
gh api -X POST repos/REPO/actions/workflows/server-status.yaml/dispatches -f ref=main
```
배포 커밋, `compose ps`, 헬스체크, 실행 중인 백필과 `~/backfill_*.json`, 경기·요약 개수, 최근 3시간 warn/error 로그, 메모리·디스크를 보여 줍니다. 결과는 실행 로그의 `Server status` 단계에 있습니다.

### 7.2 임시 조회 스크립트

Server Status에 없는 조회(특정 행 `SELECT`, 로그 grep, 특정 API 응답)는 병합하지 않는 `chore/ops-run` 브랜치로 합니다. 이 브랜치의 `server-status.yaml`은 push 트리거와 `scripts/ops-oneoff.sh`를 실행하는 단계가 추가돼 있습니다.

1. `chore/ops-run`을 체크아웃하고 `scripts/ops-oneoff.sh`를 고칩니다. 브랜치가 없으면 `main`에서 만들고 `server-status.yaml`에 `push: branches: [chore/ops-run]` 트리거와 `bash -s < scripts/ops-oneoff.sh` 단계를 추가합니다.
2. 스크립트 규칙:
   - 전체를 `main() { ... }`로 감싸고 마지막 줄을 `main </dev/null`로 합니다 (8장 stdin 문제).
   - 읽기만 합니다. `INSERT/UPDATE/DELETE`, `POST`, `restart`는 넣지 않습니다.
   - DB: `docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT ..."'`
     `PGOPTIONS`는 점검 쿼리를 DB 화면 통계에서 빼는 설정입니다(9.6). 빠뜨리면 점검 쿼리가 앱 쿼리처럼 화면에 남습니다.
   - 로그: `docker compose -f docker-compose.prod.yml logs --since 3h --no-color app | grep '<키워드>'`
   - API: `curl -s -w '%{http_code}\n' 'http://localhost:3651/...'`
3. 커밋하고 push 하면 실행됩니다. 결과 찾기:
   ```
   gh api "repos/REPO/actions/runs?head_sha=<커밋 SHA>" --jq '.workflow_runs[] | [.id, .status, .conclusion] | @tsv'
   gh api repos/REPO/actions/runs/<run_id>/jobs --jq '.jobs[0].id'
   gh api repos/REPO/actions/jobs/<job_id>/logs
   ```

### 7.3 운영 API 호출 (백필·수동 스크랩은 승인 필요)

운영 API는 서버 안(`localhost:3651`)에서 운영 키로 호출합니다. 몇 시간 걸리는 백필은 CloudFront(응답 대기 30초)를 거치지 않습니다. 키 값은 명령 안에서 `.env`로부터 읽고 출력하지 않습니다.

```
cd ~/doo_kbo_scraping_server
KEY=$(grep '^ADMIN_API_KEY=' .env | cut -d= -f2- | tr -d "'")
# 읽기 (승인 불필요)
curl -s -H "X-Admin-Key: $KEY" 'http://localhost:3651/scrape-source-health?limit=20'
# 백필 (승인 필요) — 배포 사전 점검과 Server Status가 `curl .*backfill` 프로세스로 진행 여부를 본다
nohup curl -s -X POST -H "X-Admin-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"seasonYear":2026}' http://localhost:3651/scrape/play-by-play/backfill >~/backfill_pbp.json 2>&1 &
```

7.2의 임시 조회 스크립트에서도 같은 방식으로 `GET`만 호출합니다. 키가 없거나 틀리면 401, `ADMIN_API_KEY`가 설정되지 않았으면 모든 운영 API가 401입니다(9.4).

## 8. 문제 해결

| 증상 | 원인 | 대처 |
| --- | --- | --- |
| `ssh: connect to host ... port 22: Connection timed out` | 보안 그룹이 22번을 특정 IP로만 열어 둬서 러너가 못 들어옴 | `EC2_SECURITY_GROUP_ID`와 AWS 시크릿 등록 (9장) |
| Allow SSH 단계 `UnauthorizedOperation` | IAM 정책이 틀렸거나 ARN의 계정 ID·보안 그룹 ID가 다름 | 9.2 정책으로 다시 만듦 |
| `No ED25519 host key is known` / `Host key verification failed` | `EC2_KNOWN_HOSTS`에 명령어 문자열이나 다른 호스트 줄이 들어감 | 9.3으로 값을 다시 얻어 등록 |
| Windows `ssh-keyscan`이 `choose_kex: unsupported KEX method sntrup761x25519-sha512@openssh.com` | Windows 기본 OpenSSH가 오래됨 | 9.3의 `Select-String` 방법 사용 |
| 워크플로는 초록인데 로그가 DB 백업 뒤에서 끊김 | `bash -s`로 흘려보낸 스크립트의 나머지를 `docker compose exec/run`이 stdin으로 삼킴 | 스크립트 전체를 `main() { ... }`로 감싸고 `main "$@" </dev/null` (`ERRORS.md` 2026-11-28) |
| 새 마이그레이션이 있는데 `No migrations are pending` | `migrate` 이미지를 다시 빌드하지 않음 | `build app migrate` 둘 다 빌드 (`deploy.sh`는 이미 그렇게 함) |
| `서버에서 백필 요청이 실행 중이라 중단합니다` | 백필 진행 중 | 끝나길 기다리거나 승인 받고 강제 배포 (5장) |
| `서버 저장소에 커밋되지 않은 변경이 있어 중단합니다` | 누군가 서버에서 파일을 직접 고침 | 변경 내용을 확인해 저장소에 반영하거나 버린 뒤 재배포 (승인 필요) |
| `백업 파일이 비정상적으로 작습니다` | postgres 컨테이너가 내려갔거나 덤프 실패 | Server Status로 `postgres` 상태 확인 |
| `헬스체크 실패` | app 기동 실패 (env, 마이그레이션, 메모리) | 로그 끝의 app 로그 확인, 필요하면 롤백 (6장) |
| 외부 체크만 200이 아님 | 보안 그룹 3651 인바운드 | 보안 그룹 규칙 확인 |
| 운영 API·`/admin/*`가 401 | `X-Admin-Key`/토큰 없음, 또는 `.env`에 관리자 값 없음 | 7.3 명령으로 호출, 값이 없으면 Admin Setup 실행 (9.4) |
| `POST /admin/auth/login`이 503 | `ADMIN_USERNAME`·`ADMIN_PASSWORD_HASH`·`ADMIN_JWT_SECRET` 중 없음 | Admin Setup 실행 (9.4) |
| 로그인이 429 | 같은 IP에서 10분 안에 5번 실패 | 10분 기다림 (app 재기동 시 초기화) |
| `/admin/db/queries`의 `enabled`가 `false` | postgres가 `pg_stat_statements` 없이 떠 있음(설정 반영 전) 또는 확장 마이그레이션 전 | 9.6으로 확인, 승인 받고 `postgres` 반영 |
| CloudFront 주소만 502/504 | app 재기동 중이거나 원본 설정(DNS, 3651, HTTP) 오류 | 직접 주소 헬스체크로 app 상태부터 확인, 9.5 설정 확인 |

## 9. 최초 셋업 / 시크릿 재등록

### 9.1 GitHub 시크릿

저장소 Settings → Secrets and variables → Actions:

| 시크릿 | 값 |
| --- | --- |
| `EC2_HOST` | 서버 Elastic IP |
| `EC2_SSH_KEY` | `.pem` 파일 내용 전체 |
| `EC2_KNOWN_HOSTS` | 서버 호스트 키 줄 (9.3) |
| `EC2_SECURITY_GROUP_ID` | 인스턴스 보안 그룹 ID (`sg-...`) |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | 배포 전용 IAM 사용자 키 (9.2) |
| `EC2_USER` (선택) | 기본 `ubuntu` |
| `AWS_REGION` (선택) | 기본 `ap-northeast-2` |

확인 기준: Server Status 실행 로그의 `Check secrets` 단계에서 모두 `set`.

### 9.2 배포 전용 IAM 사용자

인라인 정책은 그 보안 그룹의 인바운드 규칙 추가·삭제만 허용합니다. 정책 JSON은 [`DEPLOYMENT.md`](./DEPLOYMENT.md) 8장. 워크플로는 실행하는 동안만 러너 IP/32에 22번을 열고 끝나면 지웁니다.

### 9.3 `EC2_KNOWN_HOSTS` 값 얻기

명령어가 아니라 **출력 줄**(`<EC2_HOST> ssh-ed25519 AAAA...`)을 넣습니다.

- Linux/macOS: `ssh-keyscan -t ed25519 <EC2_HOST>`
- Windows: `ssh -i <pem> ubuntu@<EC2_HOST>`로 한 번 접속해 호스트 키를 수락한 뒤
  ```powershell
  Select-String -SimpleMatch '<EC2_HOST>' $HOME\.ssh\known_hosts | ForEach-Object Line
  ```

확인 기준: Server Status가 SSH 단계를 통과합니다.

### 9.4 관리자 계정 (Admin Setup)

1. 저장소 시크릿에 `ADMIN_USERNAME`, `ADMIN_PASSWORD`를 등록합니다. CloudFront를 만들었다면 `CLOUDFRONT_ORIGIN_SECRET`(9.5에서 원본 헤더에 넣은 값과 같은 값)도 등록합니다. 기록 질문을 켜려면 `ANTHROPIC_API_KEY`를, 로컬 SQL 모델을 쓰려면 `LOCAL_SQL_MODEL_URL`·`LOCAL_SQL_MODEL_NAME`(·터널 인증 헤더 `LOCAL_SQL_MODEL_AUTH`)도 등록합니다(모두 선택).
2. 백필이 돌고 있지 않을 때 Actions → **Admin Setup** → Run workflow. app이 잠깐 재기동됩니다.
   ```
   gh api -X POST repos/REPO/actions/workflows/admin-setup.yaml/dispatches -f ref=main
   ```
3. 워크플로가 하는 일: 러너에서 비밀번호를 scrypt 해시로 바꿔 서버 `.env`에 `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`, `CLOUDFRONT_ORIGIN_SECRET`을 쓰고, `ADMIN_JWT_SECRET`과 `ADMIN_API_KEY`는 없을 때만 새로 만듭니다(있으면 유지). 비밀번호 원문은 서버에 남지 않습니다. 기록 질문 시크릿이 있으면 `.env`에 쓰고, `ASK_RECORD_DB_PASSWORD`는 없을 때만 만들어 읽기 전용 역할 `ask_record_reader`(마이그레이션 1789600000000)의 로그인 비밀번호로 겁니다. 역할이 아직 없으면(그 마이그레이션 배포 전) 안내만 찍고 넘어가므로 배포 뒤 한 번 더 실행합니다.

확인 기준: 로그 끝에 `GET /games?limit=1 -> 200`, `POST /admin/auth/login (빈 값) -> 401`.

비밀번호를 바꿀 때는 시크릿만 바꾸고 다시 실행합니다. 발급된 토큰을 모두 무효로 하려면 서버 `.env`의 `ADMIN_JWT_SECRET` 줄을 지우고 다시 실행합니다(승인 필요).

### 9.5 CloudFront (HTTPS 주소)

AWS 콘솔 → CloudFront → 배포 생성. **한 번 만든 배포는 지우거나 새로 만들지 않습니다** (새 버전 앱에 주소가 고정됨).

| 항목 | 값 |
| --- | --- |
| 원본 도메인 | EC2 퍼블릭 IPv4 DNS (`<EC2 퍼블릭 IPv4 DNS>`, 탄력적 IP라 바뀌지 않음) |
| 프로토콜 | HTTP만, 포트 3651 |
| 원본 사용자 지정 헤더 | `X-Origin-Verify` = 임의의 긴 문자열 (9.4의 `CLOUDFRONT_ORIGIN_SECRET`과 같은 값) |
| 뷰어 프로토콜 정책 | HTTPS only |
| 허용 HTTP 메서드 | GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE |
| 캐시 정책 | CachingDisabled |
| 원본 요청 정책 | AllViewer |
| WAF | 사용 안 함 |

서버는 `X-Origin-Verify` 값이 맞는 요청만 CloudFront 경유로 보고 `CloudFront-Viewer-Address`에서 실제 IP를 읽습니다. 값이 없거나 틀리면 직접 접속으로 셉니다(동작은 같음).

확인 기준: `https://<배포 도메인>/games?limit=1`이 200, 관리자 웹에서 로그인 성공, `/admin/server/endpoints`의 `cloudfrontCount`가 늘어남.

배포 도메인: `https://<CloudFront 배포 도메인>` (2026-11-30 생성, Free 플랜, WAF 기본 보호는 모니터 모드)

### 9.6 DB 지표 (`pg_stat_statements`)

DB 화면의 쿼리 지표는 Postgres 확장 `pg_stat_statements`로 모읍니다. `docker-compose.prod.yml`의 `postgres` `command`에 `shared_preload_libraries=pg_stat_statements`(추적 쿼리 500개, 최상위 쿼리만, 유틸리티 문장 제외)가 있고, 마이그레이션 `CreateDbMetrics`가 확장을 만듭니다. 설정을 처음 반영하는 배포에서 DB가 한 번 재시작됩니다(1장 6번, 승인 필요).

서버는 매시 정각(KST)에 통계를 읽어 직전 1시간 구간으로 `db_query_metrics`에 저장하고 통계를 비웁니다. 그래서 운영 중에 `pg_stat_statements_reset()`을 따로 부르지 않습니다(부르면 그 시간 값이 빠짐). 매일 04:40 KST에 30일 지난 1시간 집계를 하루 단위로 합칩니다.

서버 상태 확인(`scripts/server-status.sh`)과 임시 조회(7.2)의 `psql`은 `PGOPTIONS='-c pg_stat_statements.track=none'`로 그 세션만 통계에서 뺍니다. DB 화면은 쿼리가 읽는 테이블로 기능 이름을 붙여서, 점검 쿼리가 섞이면 "이닝별 점수 조회"처럼 앱 기능이 느린 것으로 보입니다(2026-12-02 확인: 2초짜리 일회성 점검 쿼리와 상태 확인 집계가 앱의 이닝별 점수 쿼리와 같은 이름으로 보였음). 이 설정은 슈퍼유저만 바꿀 수 있고, 운영 DB 사용자(`DB_USERNAME`)는 슈퍼유저입니다.

확인(읽기 전용, 7.2 임시 조회 스크립트):
```
docker compose -f docker-compose.prod.yml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SHOW shared_preload_libraries" -c "SELECT extname FROM pg_extension WHERE extname = '"'"'pg_stat_statements'"'"'" -c "SELECT bucket_start, COUNT(*) FROM db_query_metrics GROUP BY 1 ORDER BY 1 DESC LIMIT 3"'
```
확인 기준: `pg_stat_statements`가 보이고, 배포 다음 정각 이후 `db_query_metrics`에 그 시간 행이 생깁니다. 설정이 안 들어가 있으면 app 로그에 `pg_stat_statements is not loaded`가 한 번 남고 수집을 건너뜁니다(앱 동작에는 영향 없음).

### 9.7 로컬 SQL 모델 연결 (맥 SSH 역방향 터널)

기록 질문의 SQL은 사용자 맥(Ollama)이 만듭니다(KAN-165). 맥이 운영 서버로 SSH 연결을 열어 두고, 서버의 docker0 주소(`172.17.0.1`) 11434 포트를 맥의 Ollama로 넘깁니다. 질문은 외부 서비스를 거치지 않고, 11434는 보안 그룹에 없어 밖에서는 닿지 않습니다. 맥은 DB에 닿지 않습니다.

1. 맥에서 터널 전용 키를 만듭니다: `ssh-keygen -t ed25519 -N "" -C model-tunnel -f ~/.ssh/kbo_model_tunnel`.
2. 저장소 시크릿 두 개를 등록합니다: `TUNNEL_PUBLIC_KEY`(`~/.ssh/kbo_model_tunnel.pub` 한 줄), `TUNNEL_HOME_IP`(맥이 있는 곳의 공인 IPv4, `curl -s https://checkip.amazonaws.com`). 공개 저장소이므로 키와 주소는 파일에 적지 않습니다.
3. Actions → **Model Tunnel Setup** → Run workflow (승인 필요, app은 재시작되지 않음). 하는 일: 집 주소를 보안 그룹 22번에 허용(설명 `model-tunnel`, 예전 주소 규칙은 지움), 키를 `restrict,port-forwarding,permitlisten="172.17.0.1:11434"`로 묶어 `authorized_keys`에 넣음, `/etc/ssh/sshd_config.d/50-model-tunnel.conf`에 `GatewayPorts clientspecified`. 로그 끝에 맥 `known_hosts`에 넣을 서버 호스트 키가 나옵니다.
4. 맥에서 터널을 띄웁니다(launchd로 상시 실행, 끊기면 다시 연결):
   ```
   ssh -N -i ~/.ssh/kbo_model_tunnel -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 \
     -o ServerAliveCountMax=3 -R 172.17.0.1:11434:127.0.0.1:11434 ubuntu@<EC2 탄력적 IP>
   ```
5. 시크릿 `LOCAL_SQL_MODEL_URL=http://host.docker.internal:11434`, `LOCAL_SQL_MODEL_NAME=<모델 이름>`을 등록하고 Admin Setup(9.4)을 실행합니다. app은 `docker-compose.prod.yml`의 `extra_hosts`로 `host.docker.internal`을 docker0 주소로 찾습니다.

확인 기준(읽기 전용, 7.2): 서버에서 `ss -ltn | grep 11434`에 `172.17.0.1:11434`, app 컨테이너 안에서 `http://host.docker.internal:11434/api/version`이 200. 집 주소가 바뀌면 `TUNNEL_HOME_IP`만 고치고 3을 다시 실행합니다. 맥이 꺼지거나 터널이 끊기면 기록 질문은 503입니다.
