#!/usr/bin/env bash
# 관리자 계정, CloudFront 원본 헤더 값, 기록 질문 설정을 운영 서버 .env에 넣고 app을 다시 띄운다.
# .github/workflows/admin-setup.yaml이 아래 변수를 stdin 앞부분에 export로 붙여 SSH로 실행한다.
#   ADMIN_USERNAME, ADMIN_PASSWORD_HASH (러너에서 만든 scrypt 해시), CLOUDFRONT_ORIGIN_SECRET(선택)
#   ANTHROPIC_API_KEY, LOCAL_SQL_MODEL_URL, LOCAL_SQL_MODEL_NAME, LOCAL_SQL_MODEL_AUTH (기록 질문, 모두 선택)
# ADMIN_JWT_SECRET, ADMIN_API_KEY, ASK_RECORD_DB_PASSWORD는 없을 때만 서버에서 새로 만든다 (값을 출력하지 않는다).
# ASK_RECORD_DB_PASSWORD는 마이그레이션 1789600000000이 만든 ask_record_reader 역할의 로그인 비밀번호로도 건다.
# stdin으로 실행되므로 전체를 main으로 감싼다 (server-status.sh 주석 참고).
main() {
  set -euo pipefail
  APP_DIR="${APP_DIR:-$HOME/doo_kbo_scraping_server}"
  COMPOSE=(docker compose -f docker-compose.prod.yml)
  cd "$APP_DIR"

  if pgrep -af 'scrape/.*backfill' >/dev/null; then
    echo '백필 요청이 실행 중이라 중단합니다 (app 재기동으로 백필이 끊깁니다).' >&2
    exit 1
  fi

  ENV_FILE=.env
  touch "$ENV_FILE"
  chmod 600 "$ENV_FILE"

  # KEY='value' 형식으로 쓴다. 작은따옴표 안은 compose가 변수로 해석하지 않는다.
  set_env() {
    local key="$1" value="$2"
    case "$value" in
      *"'"* | *$'\n'*) echo "${key} 값에 작은따옴표나 줄바꿈은 쓸 수 없습니다" >&2; exit 1 ;;
    esac
    local tmp
    tmp=$(mktemp)
    grep -v "^${key}=" "$ENV_FILE" >"$tmp" || true
    printf "%s='%s'\n" "$key" "$value" >>"$tmp"
    cat "$tmp" >"$ENV_FILE"
    rm -f "$tmp"
    echo "${key}: 설정함"
  }

  ensure_random() {
    local key="$1"
    if grep -q "^${key}=." "$ENV_FILE"; then
      echo "${key}: 기존 값 유지"
    else
      set_env "$key" "$(openssl rand -hex 32)"
    fi
  }

  set_env ADMIN_USERNAME "$ADMIN_USERNAME"
  set_env ADMIN_PASSWORD_HASH "$ADMIN_PASSWORD_HASH"
  ensure_random ADMIN_JWT_SECRET
  ensure_random ADMIN_API_KEY
  if [ -n "${CLOUDFRONT_ORIGIN_SECRET:-}" ]; then
    set_env CLOUDFRONT_ORIGIN_SECRET "$CLOUDFRONT_ORIGIN_SECRET"
  fi
  for key in ANTHROPIC_API_KEY LOCAL_SQL_MODEL_URL LOCAL_SQL_MODEL_NAME LOCAL_SQL_MODEL_AUTH; do
    if [ -n "${!key:-}" ]; then set_env "$key" "${!key}"; fi
  done
  ensure_random ASK_RECORD_DB_PASSWORD

  # 기록 질문 읽기 전용 역할에 로그인 비밀번호를 건다. 값은 명령줄이 아니라 stdin으로 넘긴다.
  db_user=$(sed -n "s/^DB_USERNAME='\{0,1\}\([^']*\)'\{0,1\}$/\1/p" "$ENV_FILE" | tail -1)
  db_name=$(sed -n "s/^DB_DATABASE='\{0,1\}\([^']*\)'\{0,1\}$/\1/p" "$ENV_FILE" | tail -1)
  reader_pw=$(sed -n "s/^ASK_RECORD_DB_PASSWORD='\{0,1\}\([^']*\)'\{0,1\}$/\1/p" "$ENV_FILE" | tail -1)
  psql_exec=("${COMPOSE[@]}" exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres psql -v ON_ERROR_STOP=1 -qAt -U "${db_user:-postgres}" -d "${db_name:-doo_kbo}")
  if [ "$("${psql_exec[@]}" -c "SELECT 1 FROM pg_roles WHERE rolname = 'ask_record_reader'" </dev/null)" = 1 ]; then
    printf "ALTER ROLE ask_record_reader LOGIN PASSWORD '%s';\n" "$reader_pw" | "${psql_exec[@]}"
    echo "ask_record_reader: 로그인 비밀번호 설정함"
  else
    echo "ask_record_reader 역할이 아직 없습니다 (마이그레이션 1789600000000 배포 뒤 다시 실행)"
  fi

  "${COMPOSE[@]}" up -d --force-recreate --no-deps app </dev/null

  for _ in $(seq 1 30); do
    status=$(curl -s -o /dev/null -w '%{http_code}' 'http://localhost:3651/games?limit=1' || true)
    [ "$status" = 200 ] && break
    sleep 3
  done
  echo "GET /games?limit=1 -> ${status}"
  login=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' \
    -d '{"username":"","password":""}' 'http://localhost:3651/admin/auth/login' || true)
  echo "POST /admin/auth/login (빈 값) -> ${login} (401이면 계정이 설정된 것, 503이면 설정 안 됨)"
  [ "$status" = 200 ]
}
main </dev/null
