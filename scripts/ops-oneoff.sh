#!/usr/bin/env bash
# One-off read-only diagnostics (not for merge): is the 2027 KBO schedule published, and what does the KBO player-movement page look like.
main() {
UA='Mozilla/5.0'
KBO=https://www.koreabaseball.com
echo "== robots.txt"
ROBOTS=$(curl -s -m 15 -A "$UA" "$KBO/robots.txt")
echo "$ROBOTS" | head -40
for M in 03 04; do
  sleep 2
  echo "== schedule 2027-$M regular"
  curl -s -m 20 -A "$UA" -X POST \
    -H 'Content-Type: application/x-www-form-urlencoded; charset=UTF-8' -H 'X-Requested-With: XMLHttpRequest' \
    -H "Referer: $KBO/Schedule/Schedule.aspx" \
    --data "leId=1&srIdList=0,9,6&seasonId=2027&gameMonth=$M&teamId=" \
    "$KBO/ws/Schedule.asmx/GetScheduleList" | python3 -c '
import sys, json, re
raw = sys.stdin.read()
try:
    d = json.loads(raw)
except Exception as e:
    print("not json:", raw[:300]); sys.exit(0)
rows = d.get("rows") or []
print("rows:", len(rows))
for r in rows[:4]:
    cells = [re.sub(r"<[^>]+>", " ", str(c.get("Text", ""))).strip() for c in r.get("row", [])]
    print(" | ".join(cells)[:200])
'
done
sleep 2
echo "== trade page"
if echo "$ROBOTS" | grep -qiE '^Disallow: */(Player.*)?[[:space:]]*$'; then
  echo "skipped: robots.txt disallows it"
else
  curl -s -m 20 -A "$UA" -w '\nHTTP %{http_code}\n' "$KBO/Player/Trade.aspx" | python3 -c '
import sys, re
h = sys.stdin.read()
print("bytes:", len(h), "| status:", h.strip().splitlines()[-1])
t = re.search(r"<title>(.*?)</title>", h, re.S)
print("title:", t.group(1).strip() if t else None)
strip = lambda s: re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s)).strip()
for m in re.finditer(r"<select[^>]*(?:name|id)=\"([^\"]+)\"[^>]*>(.*?)</select>", h, re.S):
    opts = [strip(o) for o in re.findall(r"<option[^>]*>(.*?)</option>", m.group(2), re.S)]
    print("select", m.group(1), len(opts), opts[:16])
for tb in re.findall(r"<table[^>]*>(.*?)</table>", h, re.S)[:2]:
    rows = re.findall(r"<tr[^>]*>(.*?)</tr>", tb, re.S)
    print("table rows:", len(rows))
    for r in rows[:9]:
        print("  ", " | ".join(strip(c) for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", r, re.S))[:220])
print("paging:", bool(re.search(r"class=\"paging\"|__doPostBack|btnNo", h)), "| viewstate:", "__VIEWSTATE" in h)
'
fi
}
main </dev/null
