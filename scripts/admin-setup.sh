#!/usr/bin/env bash
# 관리자 계정과 CloudFront 원본 헤더 값을 운영 서버 .env에 넣고 app을 다시 띄운다.
# .github/workflows/admin-setup.yaml이 아래 변수를 stdin 앞부분에 export로 붙여 SSH로 실행한다.
#   ADMIN_USERNAME, ADMIN_PASSWORD_HASH (러너에서 만든 scrypt 해시), CLOUDFRONT_ORIGIN_SECRET(선택)
# ADMIN_JWT_SECRET, ADMIN_API_KEY는 없을 때만 서버에서 새로 만든다 (값을 출력하지 않는다).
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
