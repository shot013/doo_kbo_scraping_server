#!/usr/bin/env bash
# One-off read-only (KAN-163): KBO record page structure (Basic2, Runner, pager) and completeness of the 5 ask-record tables.
main() {
  cd ~/doo_kbo_scraping_server
  echo '##### DB'
  docker compose -f docker-compose.prod.yml exec -T -e PGOPTIONS='-c pg_stat_statements.track=none' postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT 'batting' AS t, season_year, count(*) AS n, count(DISTINCT team_code) AS teams, max(games) AS max_g, sum(qualified::int) AS qualified, max(updated_at) AT TIME ZONE 'Asia/Seoul' AS last_kst FROM season_batting_stats GROUP BY 2
UNION ALL SELECT 'pitching', season_year, count(*), count(DISTINCT team_code), max(games), sum(qualified::int), max(updated_at) AT TIME ZONE 'Asia/Seoul' FROM season_pitching_stats GROUP BY 2 ORDER BY 1,2;
SELECT team_code, count(*) AS n, max(games) AS max_g, sum(plate_appearances) AS pa FROM season_batting_stats WHERE season_year=2026 GROUP BY 1 ORDER BY 1;
SELECT team_code, count(*) AS n, max(games) AS max_g FROM season_pitching_stats WHERE season_year=2026 GROUP BY 1 ORDER BY 1;
SELECT team_code, player_name, games, plate_appearances, hits, home_runs, batting_average FROM season_batting_stats WHERE season_year=2026 ORDER BY home_runs DESC, hits DESC LIMIT 8;
SELECT season_year, count(*) AS n, max(games_played) AS max_gp, max(updated_at) AT TIME ZONE 'Asia/Seoul' AS last_kst FROM standings GROUP BY 1 ORDER BY 1;
SELECT season_year, series, status, count(*) FROM games GROUP BY 1,2,3 ORDER BY 1,2,3;
SELECT count(*) AS players, count(DISTINCT team_code) AS teams, count(position) AS pos, count(back_number) AS back_no, count(birth_date) AS birth FROM players;
SELECT source_name, status, count(*), max(scraped_at) AT TIME ZONE 'Asia/Seoul' AS last_kst, max(items_scraped) AS max_items FROM scrape_source_health WHERE source_name LIKE 'kbo-season%' AND scraped_at > now() - interval '30 days' GROUP BY 1,2;
SQL
  echo '##### KBO pages'
  JS=$(cat <<'JSEOF'
// KAN-163 read-only probe: KBO record page structure (GET + team-filter postback + page 2).
const cheerio = require('cheerio');
const zlib = require('zlib');
const P = 'ctl00$ctl00$ctl00$cphContents$cphContents$cphContents$';
const I = 'cphContents_cphContents_cphContents_';
const UA = 'Mozilla/5.0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = 'https://www.koreabaseball.com/Record/Player/';
const PAGES = ['HitterBasic/Basic1.aspx', 'HitterBasic/Basic2.aspx', 'Runner/Basic.aspx'];
const TEAM = process.env.TEAM || 'LG';

function describe(tag, $, dump) {
  console.log(`--- ${tag}`);
  $('select').each((_, s) => {
    const id = $(s).attr('id') || '';
    if (!/ddl(Season|Series|Team|Pos|Situation)/.test(id)) return;
    const opts = $(s).find('option').toArray().map((o) => `${$(o).attr('value')}=${$(o).text().trim()}${$(o).attr('selected') !== undefined ? '*' : ''}`);
    console.log(`select ${id.replace(I, '')}: ${opts.slice(0, 30).join(' | ')}`);
  });
  ['hfPage', 'hfOrderByCol', 'hfOrderBy'].forEach((h) => console.log(`${h}=${$(`#${I}${h}`).val()}`));
  const t = $('table.tData01').first();
  console.log('thead:', t.find('thead th').toArray().map((th) => $(th).text().trim() + (($(th).find('a').attr('href') || '').match(/sort\('([^']+)'/) ? `(${RegExp.$1})` : '')).join(' | '));
  const rows = t.find('tbody tr').toArray();
  console.log('rows:', rows.length);
  const cells = (r) => $(r).find('td').toArray().map((c) => $(c).text().trim()).join(' | ');
  rows.slice(0, 2).forEach((r) => console.log('  ', cells(r)));
  if (rows.length > 2) console.log('  last:', cells(rows[rows.length - 1]));
  const pager = $('.paging').first();
  console.log('pager:', (pager.html() || '(none)').replace(/\s+/g, ' ').slice(0, 1500));
  if (dump) {
    const gz = zlib.gzipSync(Buffer.from($.html())).toString('base64');
    console.log(`FIXTURE_BEGIN ${dump}`);
    for (let i = 0; i < gz.length; i += 200) console.log(gz.slice(i, i + 200));
    console.log(`FIXTURE_END ${dump}`);
  }
}

function formOf($, overrides) {
  const form = new URLSearchParams();
  $('input[type=hidden]').each((_, el) => {
    const n = $(el).attr('name');
    if (n) form.set(n, $(el).val() || '');
  });
  $('select').each((_, s) => {
    const n = $(s).attr('name');
    if (n) form.set(n, $(s).find('option[selected]').attr('value') ?? $(s).find('option').first().attr('value') ?? '');
  });
  for (const [k, v] of Object.entries(overrides)) form.set(k, v);
  return form;
}

async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  return { res, $: cheerio.load(await res.text()), cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
async function post(url, form, cookie) {
  const res = await fetch(url, {
    method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Referer: url, ...(cookie ? { Cookie: cookie } : {}) },
    body: form.toString(),
  });
  return cheerio.load(await res.text());
}

(async () => {
  for (const page of PAGES) {
    const url = BASE + page;
    const slug = page.replace(/[/.]/g, '-').toLowerCase();
    console.log(`##### ${url}`);
    try {
      const g = await get(url);
      console.log('GET status', g.res.status);
      describe('GET default', g.$, null);
      await sleep(2000);
      // team filter postback, regular season (series 0)
      const f1 = formOf(g.$, {
        __EVENTTARGET: `${P}ddlTeam$ddlTeam`, __EVENTARGUMENT: '',
        [`${P}ddlSeries$ddlSeries`]: '0', [`${P}ddlTeam$ddlTeam`]: TEAM,
      });
      const $1 = await post(url, f1, g.cookie);
      describe(`POST team=${TEAM} series=0`, $1, `${slug}-team-${TEAM}-p1`);
      await sleep(2000);
      // page 2 via pager postback target found in the response
      const hrefs = $1('.paging a').toArray().map((a) => ($1(a).attr('href') || '')).join(' ');
      const m = hrefs.match(/__doPostBack\('([^']*btnNo2[^']*)'/);
      if (!m) { console.log('no page-2 target'); continue; }
      const f2 = formOf($1, { __EVENTTARGET: m[1], __EVENTARGUMENT: '' });
      const $2 = await post(url, f2, g.cookie);
      describe(`POST team=${TEAM} page 2 (${m[1]})`, $2, `${slug}-team-${TEAM}-p2`);
      await sleep(2000);
    } catch (e) {
      console.log('ERROR', e && e.message);
    }
  }
  console.log('##### done');
})();
JSEOF
)
  docker compose -f docker-compose.prod.yml exec -T -e TEAM=LG app node -e "$JS"
}
main </dev/null
