# 기여 가이드

이 프로젝트에 기여하는 인원이 늘어나도 리뷰 비용을 줄이고 충돌을 예방할 수 있도록,
아래 규칙은 최소한의 합의 사항입니다.

## 브랜치 전략

- `main` — 항상 배포 가능한 상태. 직접 push 금지, PR로만 병합.
- `develop` — 다음 배포를 준비하는 통합 브랜치. 기능 브랜치는 여기서 분기.
- `feature/{짧은-설명}` — 새 기능. 이슈가 있으면 `feature/{issue번호}-{짧은-설명}`. 예: `feature/team-standings`, `feature/42-team-standings`
- `fix/{짧은-설명}` — 버그 수정 (이슈 번호는 기능 브랜치와 같이 선택)
- `chore/{짧은-설명}` — 빌드/설정/의존성 등 코드 동작에 영향 없는 변경
- `docs/{짧은-설명}` — 문서만 바꾸는 변경
- `release/{version}` — 배포 준비 (버전 고정, 최종 QA)

브랜치명, 커밋 메시지 형식, `main` 직접 push 금지는 Claude Code의 `guard-git` 훅이 기계적으로 검사합니다.

기능 브랜치는 완료 후 삭제합니다. `develop`이 오래 밀리지 않도록 주기적으로
`main`에 병합하고 새로 분기하세요.

## 커밋 메시지 (Conventional Commits)

```
<type>(<scope>): <subject>

<body (선택)>
```

- `type`: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`, `perf`
- `scope`: 영향받는 feature/모듈명 (예: `game`, `standings`, `scrape`)
- `subject`: 명령형, 소문자 시작, 마침표 없이

예시:
```
feat(game): add pagination and sorting to games endpoint
fix(scrape): retry request on timeout
chore: bump dependency to latest
```

## PR 규칙

- PR 하나 = 리뷰 가능한 단위 하나. 여러 기능을 한 PR에 묶지 않습니다.
- PR 설명에는 변경 이유와 테스트 방법을 반드시 포함합니다 (템플릿 참고).
- 최소 1명 이상의 승인 후 병합합니다.
- 병합 전 `npm run format:check`, `npm run lint:check`, `npm run test`가 로컬에서 통과해야 합니다.
  (CI에서도 동일한 순서로 실행됩니다.)
- 엔드포인트를 추가·변경했다면 같은 PR에서 `README.md`의 `## API 목록`/`## API 호출 플로우`를 갱신합니다.
- 모듈 추가·삭제, 외부 연결, 데이터 흐름, 배포 절차처럼 구조가 바뀌면 같은 PR에서 [docs/STRUCTURE.md](docs/STRUCTURE.md)(구조도)를 갱신합니다.
- Squash merge를 기본으로 사용합니다.

## 코드 작성 규칙

- 새 기능은 `src/modules/example/`의 폴더 구조를 그대로 복사해서 시작하세요.
  (레이어 분리 등 자세한 내용은 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [.claude/rules/architecture.md](.claude/rules/architecture.md) 참고)
- 도메인/핵심 로직 레이어(`domain/`)는 Nest 프레임워크나 `application/`/`infrastructure/`를 import하지 않습니다.
- `npm run lint:check`는 경고가 하나라도 있으면 실패합니다 (`--max-warnings 0`).
- 이미 `develop`/`main`에 병합된 마이그레이션은 수정하지 않고 새 마이그레이션을 추가합니다.
