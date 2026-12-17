#!/usr/bin/env bash
# One-off read-only (KAN-165): 맥북 SSH 역방향 터널 준비 확인. 바꾸는 것 없음.
main() {
  cd ~/doo_kbo_scraping_server
  echo "--- os / ssh"; lsb_release -ds 2>/dev/null; ssh -V 2>&1
  echo "--- sshd include"; grep -nE '^\s*(Include|GatewayPorts|AllowTcpForwarding|PasswordAuthentication|PermitRootLogin)' /etc/ssh/sshd_config; ls /etc/ssh/sshd_config.d/ 2>/dev/null
  echo "--- docker0"; ip -4 addr show docker0 | grep inet
  echo "--- compose networks"; docker network ls --format '{{.Name}} {{.Driver}}'; docker network inspect doo_kbo_scraping_server_default --format '{{range .IPAM.Config}}{{.Subnet}} gw={{.Gateway}}{{end}}' 2>/dev/null
  echo "--- firewall"; sudo -n ufw status 2>&1 | head -5; sudo -n iptables -S INPUT 2>&1 | head -5
  echo "--- listening 11434"; ss -ltn | grep 11434 || echo none
  echo "--- authorized_keys lines"; wc -l < ~/.ssh/authorized_keys
}
main </dev/null
