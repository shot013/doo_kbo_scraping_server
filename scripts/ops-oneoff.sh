#!/usr/bin/env bash
# One-off read-only (KAN-163 백필 준비): KBO 기록 페이지의 시즌 선택 칸 모양만 본다. 저장 없음. 요청 사이 2초.
main() {
  UA='Mozilla/5.0'
  for u in Record/Player/HitterBasic/Basic1.aspx Record/Player/Runner/Basic.aspx Record/TeamRank/TeamRank.aspx; do
    echo "== $u"
    curl -s -m 20 -A "$UA" "https://www.koreabaseball.com/$u" -o /tmp/p.html
    grep -o '<select[^>]*ddl\(Season\|Year\)[^>]*>' /tmp/p.html | head -2
    grep -o '<option[^>]*selected[^>]*>[0-9]\{4\}' /tmp/p.html | head -3
    echo "options: $(grep -A400 'ddl\(Season\|Year\)' /tmp/p.html | grep -o 'option value="[0-9]\{4\}"' | head -1) ... $(grep -A400 'ddl\(Season\|Year\)' /tmp/p.html | grep -o 'option value="[0-9]\{4\}"' | tail -1) count=$(grep -A400 'ddl\(Season\|Year\)' /tmp/p.html | grep -c 'option value="[0-9]\{4\}"')"
    grep -o 'btnSearch[^"]*"' /tmp/p.html | head -2
    grep -o "__doPostBack('[^']*ddl\(Season\|Year\)[^']*'" /tmp/p.html | head -1
    rm -f /tmp/p.html
    sleep 2
  done
}
main </dev/null
