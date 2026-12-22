# 기록 질문 모델 비교 시험 (KAN-165)

말로 묻는 기록 질문을 SQL로 바꾸는 모델을 고르기 위한 시험이다. 서버 빌드(`nest build`)에는 들어가지 않는다.

## 들어 있는 것

| 파일 | 내용 |
| --- | --- |
| `questions.json` | 정답 질문 세트 45문항. 쉬움 14, 조건 필요 12, 집계·비교 9, 범위 밖 7, 기록 없음 3 |
| `questions-holdout.json` | 확인용 새 질문 20문항. 쉬움 6, 조건 필요 5, 집계·비교 5, 범위 밖 2, 기록 없음 2. 지시문을 고칠 때 보지 않고 실력 확인에만 쓴다 |
| `questions-generated.json` | 틀로 만든 질문 139문항(사용자 질문 없음). 이동 공시 15문항 포함. 파인튜닝 전후 비교용이며, 학습 데이터와 같은 생성기로 만들어 점수가 후할 수 있으니 손으로 쓴 두 세트와 함께 본다 |
| `questions-blind.json` | v2 학습 데이터를 만들기 전에 손으로 쓴 새 질문 51문항(사용자 질문 없음). 정답 SQL도 학습에서 뺐다. 결과를 보고 학습 데이터를 고쳤다면 새 문항으로 바꾼다 |
| `src/run.ts` | 시험 실행기. 지시문(`buildSqlSystemPrompt`)과 출력 검사(`extractModelAnswer`)는 서버 코드 `src/modules/ask-record/domain`의 것을 그대로 쓴다 |
| `src/compare.ts` | 정답 SQL과 모델 SQL의 실행 결과 비교 |
| `results/` | 실행 결과(`<label>.json` 전체 기록, `<label>.md` 요약표) |

## 채점 방법

- `expect: "sql"`: 정답 SQL과 모델 SQL을 같은 DB에서 읽기 전용 트랜잭션(2초 제한)으로 실행하고, 행 수가 같고 정답의 열마다 같은 값을 가진 열이 모델 결과에 있으면 맞음. 모델이 열을 더 내는 것은 괜찮다. `ordered: true` 문항만 행 순서를 본다. 10행을 넘기면 틀림.
- `OUT_OF_SCOPE`: 모델이 같은 토큰을 내야 맞음.
- `NO_RECORD`: 같은 토큰을 내거나, 실행 결과가 비어 있으면 맞음.
- 정답 SQL은 2026 시즌 데이터 기준이다. 운영 DB 스냅숏(2026-12-16)에 타자 새 열을 채운 DB로 만들었다.

## 실행

DB 접속은 서버와 같은 `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE` 환경 변수를 쓴다.

```bash
# 채점기 자체 확인: 정답 SQL을 그대로 넣으면 100%가 나와야 한다
npx ts-node --transpile-only eval/ask-record/src/run.ts --models gold --label selftest

# Claude (키는 환경 변수로만 준다. 파일이나 채팅에 적지 않는다)
ANTHROPIC_API_KEY=... npx ts-node --transpile-only eval/ask-record/src/run.ts \
  --models claude-haiku-5-5@low,claude-sonnet-5-5@low --label 20261217-claude

# 데스크탑 Ollama (터널 주소, 터널 인증 헤더가 있으면 OLLAMA_AUTHORIZATION)
OLLAMA_BASE_URL=https://<터널 주소> npx ts-node --transpile-only eval/ask-record/src/run.ts \
  --models ollama:qwen2.5-coder:7b,ollama:qwen2.5-coder:14b,ollama:sqlcoder:7b --label 20261217-local

# 일부 문항만
... --ids E01,C01,O01

# 확인용 새 질문 세트
... --questions questions-holdout.json

# 채점기 단위 테스트
npx jest --rootDir eval/ask-record
```

서버처럼 실행 오류 때 한 번 더 묻고(`--no-repair`로 끔), 비율 순위에 빠진 규정 조건과 빠진 이름·기준 열을 채운 SQL로 채점한다(`--no-evidence`로 끔).

`--models` 형식: `claude-haiku-5-5@low`처럼 `@` 뒤에 effort(생략하면 low), Ollama는 `ollama:<모델 이름>`.
비용은 2026-12-16 가격(Haiku 5.5 입력 0.10·출력 0.50, Sonnet 5.5 입력 2·출력 10달러, 1M 토큰당)으로 계산한다.
