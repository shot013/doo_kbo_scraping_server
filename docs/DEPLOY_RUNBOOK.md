# 운영 배포 런북

운영 서버에 배포하고, 배포 결과와 서버 상태를 확인하고, 문제가 생겼을 때 대처하는 절차입니다. 각 단계는 **명령 → 확인 기준 → 실패 시 대처** 순서로 적었습니다. 구조와 배경 설명은 [`DEPLOYMENT.md`](./DEPLOYMENT.md) 8장을 봅니다.

## 0. 전제

- 운영 서버: EC2(Ubuntu) 한 대, `~/doo_kbo_scraping_server`에서 `docker-compose.prod.yml`로 `app`·`postgres`·`migrate`를 띄웁니다. API 포트 3651.
- 서버 접속은 GitHub Actions로만 합니다. PC가 꺼져 있어도 휴대폰의 GitHub 앱/웹이나 `gh api`로 전부 할 수 있습니다.
- 사람의 승인이 필요한 작업: `main` 병합(= 배포), 강제 배포, 마이그레이션 되돌리기, DB 복구, 백필/스크래핑 POST 등 운영 데이터를 바꾸는 모든 작업.
- 승인 없이 해도 되는 작업: 상태 조회, 로그 확인, DB `SELECT`, `GET` 요청 같은 읽기 전용 조회.
- 서버 로그 시각은 UTC입니다 (KST = UTC+9).
- 스케줄: 경기·시즌 기록 수집은 매시 정각 17:00–01:00 KST, 로스터 수집은 매일 18:00 KST.

아래 `gh api` 명령의 `REPO`는 `shot013/doo_kbo_scraping_server`입니다.

## 1. 배포 준비

1. 배포할 PR이 모두 `develop`에 squash merge 됐는지 확인합니다.
   ```
   git fetch origin
   git log --oneline origin/main..origin/develop
   ```
   - 확인 기준: 배포하려는 커밋만 보이고, 의도하지 않은 커밋이 없습니다.
2. `develop`의 CI가 초록인지 확인합니다 (Actions 탭 또는 `gh api "repos/REPO/actions/runs?branch=develop&per_page=1" --jq '.workflow_runs[0].conclusion'` → `success`).
3. 새 마이그레이션이 있는지 확인합니다.
   ```
   git diff --stat origin/main origin/develop -- src/database/migrations
   ```
   - 있으면 사람에게 "마이그레이션 포함"을 알리고 승인을 받습니다. 배포 스크립트가 자동으로 실행합니다.
4. 서버에서 백필이 돌고 있지 않은지 확인합니다 (7장 Server Status의 `backfill` 항목). 백필은 수 시간 걸리는 단일 HTTP 요청이라 배포로 app이 재기동되면 끊깁니다.
   - 돌고 있으면: 끝날 때까지 기다리거나, 끊어도 되는지 사람에게 묻습니다. 배포 스크립트도 이 경우 중단합니다.
5. 가능하면 정각 수집(17:00–01:00 KST 매시 정각) 직전·직후를 피합니다.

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
   - DB: `docker compose -f docker-compose.prod.yml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT ..."'`
   - 로그: `docker compose -f docker-compose.prod.yml logs --since 3h --no-color app | grep '<키워드>'`
   - API: `curl -s -w '%{http_code}\n' 'http://localhost:3651/...'`
3. 커밋하고 push 하면 실행됩니다. 결과 찾기:
   ```
   gh api "repos/REPO/actions/runs?head_sha=<커밋 SHA>" --jq '.workflow_runs[] | [.id, .status, .conclusion] | @tsv'
   gh api repos/REPO/actions/runs/<run_id>/jobs --jq '.jobs[0].id'
   gh api repos/REPO/actions/jobs/<job_id>/logs
   ```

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
