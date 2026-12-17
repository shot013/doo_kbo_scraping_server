#!/usr/bin/env bash
# 운영 서버(EC2)에서 실행된다 (.github/workflows/model-tunnel-setup.yaml이 ssh로 넘김).
# 로컬 SQL 모델을 돌리는 맥이 SSH 역방향 터널을 열 수 있게 한다 (KAN-165, docs/DEPLOY_RUNBOOK.md 9.7).
# - 터널 전용 공개 키를 authorized_keys에 넣되, 셸·명령 없이 docker0 주소의 11434 포트 하나만 열 수 있게 묶는다.
# - sshd가 그 주소(docker0)에 포트를 열 수 있게 GatewayPorts clientspecified를 켠다. app 컨테이너는
#   host.docker.internal(= docker0)로 닿고, 보안 그룹에 11434가 없어 밖에서는 닿지 않는다.
# 입력: TUNNEL_PUBLIC_KEY (환경 변수). 값은 출력하지 않는다.
main() {
  set -euo pipefail
  local tag='model-tunnel'
  local bridge_ip
  bridge_ip=$(ip -4 -o addr show docker0 | awk '{print $4}' | cut -d/ -f1)
  [ -n "$bridge_ip" ] || { echo "::error::docker0 주소를 찾지 못했습니다"; exit 1; }

  # shellcheck disable=SC2086
  set -- $TUNNEL_PUBLIC_KEY
  [ "${1:-}" = 'ssh-ed25519' ] && [ -n "${2:-}" ] || { echo "::error::TUNNEL_PUBLIC_KEY가 ssh-ed25519 공개 키가 아닙니다"; exit 1; }
  local line="restrict,port-forwarding,permitlisten=\"${bridge_ip}:11434\" $1 $2 ${tag}"

  local keys=~/.ssh/authorized_keys
  local tmp
  tmp=$(mktemp)
  grep -v " ${tag}\$" "$keys" >"$tmp" || true
  printf '%s\n' "$line" >>"$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$keys"
  echo "authorized_keys: 터널 키 1줄 ($(grep -c " ${tag}\$" "$keys")), 전체 $(wc -l <"$keys")줄"

  local conf=/etc/ssh/sshd_config.d/50-model-tunnel.conf
  printf '# KAN-165 맥 SSH 역방향 터널 (scripts/model-tunnel-setup.sh)\nGatewayPorts clientspecified\n' |
    sudo tee "$conf" >/dev/null
  if ! sudo sshd -t; then
    sudo rm -f "$conf"
    echo "::error::sshd 설정 검사 실패, 되돌렸습니다"
    exit 1
  fi
  sudo systemctl reload ssh
  echo "sshd: GatewayPorts clientspecified 반영"

  echo "맥에서 열 터널: -R ${bridge_ip}:11434:127.0.0.1:11434"
  echo "서버 호스트 키(맥 known_hosts용):"
  awk '{print $1" "$2}' /etc/ssh/ssh_host_ed25519_key.pub
  ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
  echo "지금 터널: $(ss -ltn | grep -c ":11434 " || true)개 열림"
}
main </dev/null
