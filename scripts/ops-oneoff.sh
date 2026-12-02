#!/usr/bin/env bash
# Read-only: docker 재시작 뒤 메모리 확인.
main() {
free -m | sed -n 2,3p
ps -o rss=,comm= -C dockerd | awk '{print "dockerd rss="int($1/1024)"MB"}'
}
main </dev/null
