import { Injectable, Logger } from '@nestjs/common';
import * as cheerio from 'cheerio';
import { parseInningsPitched } from '../../../../common/kbo/innings';
import { KBO_TEAMS, resolveKboTeam } from '../../../../common/kbo/kbo-team';
import { assertPageSeason, selectedSeason } from './kbo-page-season';
import { SCRAPE_REQUEST_TIMEOUT_MS } from './scrape-request';

export const SEASON_HITTER_SOURCE_URL =
  'https://www.koreabaseball.com/Record/Player/HitterBasic/Basic1.aspx';
/** 타자 기본기록 두 번째 쪽: 볼넷, 삼진, 병살, 장타율, 출루율, OPS, 득점권 타율 (KAN-163). */
export const SEASON_HITTER_DETAIL_SOURCE_URL =
  'https://www.koreabaseball.com/Record/Player/HitterBasic/Basic2.aspx';
/** 주루 기본기록: 도루, 도루 실패 (KAN-163). */
export const SEASON_RUNNER_SOURCE_URL =
  'https://www.koreabaseball.com/Record/Player/Runner/Basic.aspx';
export const SEASON_PITCHER_SOURCE_URL =
  'https://www.koreabaseball.com/Record/Player/PitcherBasic/Basic1.aspx';

const FORM_PREFIX = 'ctl00$ctl00$ctl00$cphContents$cphContents$cphContents$';
const FORM_ID_PREFIX = 'cphContents_cphContents_cphContents_';
export const SEASON_STATS_SEASON_SELECT_ID = `${FORM_ID_PREFIX}ddlSeason_ddlSeason`;
/** 시리즈 드롭다운의 정규시즌 값. 기본 선택값은 시기에 따라 한국시리즈일 때가 있어 직접 고른다. */
const REGULAR_SEASON_SERIES = '0';
const REQUEST_DELAY_MS = 1000;
const RETRY_DELAY_MS = 3000;
/** 한 팀이 넘길 쪽 수의 상한. 한 쪽에 30명이라 실제로는 두 쪽을 넘지 않는다. */
const MAX_PAGES_PER_TEAM = 10;

export interface ScrapedSeasonBattingStat {
  teamCode: string;
  teamName: string;
  playerName: string;
  rank: number;
  battingAverage: string | null;
  games: number;
  plateAppearances: number;
  atBats: number;
  runs: number;
  hits: number;
  doubles: number;
  triples: number;
  homeRuns: number;
  totalBases: number;
  rbi: number;
  sacrificeHits: number;
  sacrificeFlies: number;
  /** 아래는 Basic2·주루 페이지 값이다. 그 페이지에서 선수를 찾지 못하면 `null`. */
  walks: number | null;
  intentionalWalks: number | null;
  hitByPitch: number | null;
  strikeouts: number | null;
  groundedIntoDoublePlays: number | null;
  sluggingPct: string | null;
  onBasePct: string | null;
  ops: string | null;
  scoringPositionAvg: string | null;
  stolenBases: number | null;
  caughtStealing: number | null;
}

export interface ScrapedSeasonPitchingStat {
  teamCode: string;
  teamName: string;
  playerName: string;
  rank: number;
  era: string | null;
  games: number;
  wins: number;
  losses: number;
  saves: number;
  holds: number;
  winPct: string | null;
  inningsPitched: string;
  hitsAllowed: number;
  homeRunsAllowed: number;
  walksAllowed: number;
  hitByPitch: number;
  strikeoutsPitched: number;
  runsAllowed: number;
  earnedRuns: number;
  whip: string | null;
}

type BattingBasicRow = Omit<
  ScrapedSeasonBattingStat,
  keyof BattingDetailValues | keyof RunningValues
>;

interface BattingDetailValues {
  walks: number;
  intentionalWalks: number;
  hitByPitch: number;
  strikeouts: number;
  groundedIntoDoublePlays: number;
  sluggingPct: string | null;
  onBasePct: string | null;
  ops: string | null;
  scoringPositionAvg: string | null;
}

interface BattingDetailRow extends BattingDetailValues {
  teamCode: string;
  playerName: string;
  battingAverage: string | null;
}

interface RunningValues {
  stolenBases: number;
  caughtStealing: number;
}

interface RunningRow extends RunningValues {
  teamCode: string;
  playerName: string;
  games: number;
}

type RowParser<T> = (cells: string[]) => T;

/**
 * KBO 공식 기록실(HitterBasic Basic1·Basic2, Runner Basic, PitcherBasic Basic1)은 필터 없이
 * GET 요청하면 정렬 기준 통계의 규정 충족 선수만 노출해, 충족자가 없는 팀은 결과에서 통째로
 * 빠진다. 팀 선택 필터(ddlTeam)로 10개 구단을 순회하며 POST 요청을 보내면 규정 충족 여부와
 * 무관하게 해당 팀의 전체 선수 목록을 받을 수 있어, 이 방식으로 팀별 전체 로스터를 수집한다.
 * 한 쪽에 30명까지라 쪽 번호(ucPager) postback으로 나머지 쪽도 받는다 (KAN-163). 이 경우
 * `rank`는 리그 전체 순위가 아니라 각 팀 내에서의 나열 순서를 의미한다.
 *
 * 요청은 모두 차례로 보내고 사이에 1초(수동 수집은 `requestDelayMs`)를 쉰다. 실패한 요청은 3초 뒤 한 번 더 보낸다.
 */
@Injectable()
export class SeasonStatsScraper {
  private readonly logger = new Logger(SeasonStatsScraper.name);

  async scrapeBatting(
    seasonYear: number,
    requestDelayMs = REQUEST_DELAY_MS,
  ): Promise<ScrapedSeasonBattingStat[]> {
    const basicRows = await this.scrapeAllTeams(
      SEASON_HITTER_SOURCE_URL,
      seasonYear,
      'season batting',
      parseBattingBasicCells,
      requestDelayMs,
    );
    const detailRows = await this.scrapeAllTeams(
      SEASON_HITTER_DETAIL_SOURCE_URL,
      seasonYear,
      'season batting detail',
      parseBattingDetailCells,
      requestDelayMs,
    );
    const runningRows = await this.scrapeAllTeams(
      SEASON_RUNNER_SOURCE_URL,
      seasonYear,
      'season running',
      parseRunningCells,
      requestDelayMs,
    );

    const basic = dedupeByStatKey(basicRows, (kept, dropped) =>
      this.logDuplicate('batting', kept, dropped),
    );
    const { stats, missingDetail, missingRunning } = mergeBattingRows(
      basic,
      detailRows,
      runningRows,
    );
    this.logger.log(
      `Scraped ${stats.length} season batting stat rows (no detail: ${missingDetail}, no running: ${missingRunning})`,
    );
    return stats;
  }

  async scrapePitching(
    seasonYear: number,
    requestDelayMs = REQUEST_DELAY_MS,
  ): Promise<ScrapedSeasonPitchingStat[]> {
    const rows = await this.scrapeAllTeams(
      SEASON_PITCHER_SOURCE_URL,
      seasonYear,
      'season pitching',
      parsePitchingCells,
      requestDelayMs,
    );
    this.logger.log(`Scraped ${rows.length} season pitching stat rows`);
    return dedupeByStatKey(rows, (kept, dropped) =>
      this.logDuplicate('pitching', kept, dropped),
    );
  }

  private logDuplicate(
    kind: string,
    kept: DedupableSeasonStat,
    dropped: DedupableSeasonStat,
  ): void {
    this.logger.warn(
      `Duplicate season ${kind} row for ${kept.teamCode} ${kept.playerName}: kept rank=${kept.rank} games=${kept.games}, dropped rank=${dropped.rank} games=${dropped.games}`,
    );
  }

  /**
   * 페이지를 한 번 GET해 ASP.NET 폼 상태를 받고, 그 상태로 팀마다 팀 필터를 postback한다.
   * 시즌이 KBO 기본 선택값과 다르면 시즌 드롭다운을 먼저 postback하고, 응답마다 시즌을
   * `assertPageSeason`으로 확인한다. 시리즈는 정규시즌으로 고른다. 둘째 쪽부터는 바로 앞 응답의 폼 상태로 쪽 번호를 postback한다.
   */
  private async scrapeAllTeams<T>(
    url: string,
    seasonYear: number,
    kind: string,
    parse: RowParser<T>,
    requestDelayMs: number,
  ): Promise<T[]> {
    const rows: T[] = [];
    // 앞 페이지(또는 앞의 타자 수집)의 마지막 요청과도 같은 만큼 띄운다.
    await delay(requestDelayMs);
    const first = await this.openForm(url, kind);
    let $start = first.$;
    // 지난 시즌(백필)은 시즌 드롭다운을 먼저 postback해 그 시즌의 폼 상태를 받는다.
    if (selectedSeason($start, SEASON_STATS_SEASON_SELECT_ID) !== seasonYear) {
      await delay(requestDelayMs);
      $start = await this.postback(
        url,
        buildPostbackForm($start, `${FORM_PREFIX}ddlSeason$ddlSeason`, {
          [`${FORM_PREFIX}ddlSeason$ddlSeason`]: String(seasonYear),
        }),
        first.cookie,
        seasonYear,
        kind,
      );
    }

    for (const team of KBO_TEAMS) {
      await delay(requestDelayMs);
      let $ = await this.postback(
        url,
        buildPostbackForm($start, `${FORM_PREFIX}ddlTeam$ddlTeam`, {
          [`${FORM_PREFIX}ddlSeries$ddlSeries`]: REGULAR_SEASON_SERIES,
          [`${FORM_PREFIX}ddlTeam$ddlTeam`]: team.code,
          [`${FORM_PREFIX}hfPage`]: '1',
        }),
        first.cookie,
        seasonYear,
        kind,
      );
      this.collectRows($, parse, rows, kind);

      const pageTargets = findPageTargets($).slice(0, MAX_PAGES_PER_TEAM - 1);
      for (const target of pageTargets) {
        await delay(requestDelayMs);
        $ = await this.postback(
          url,
          buildPostbackForm($, target, {}),
          first.cookie,
          seasonYear,
          kind,
        );
        this.collectRows($, parse, rows, kind);
      }
    }
    return rows;
  }

  /**
   * 페이지를 GET해 postback에 쓸 폼 상태를 받는다. KBO가 가끔 폼 상태 없는 페이지를 200으로
   * 돌려줘(2026-12-16 17시 회차 실패) 이때도 3초 뒤 한 번 더 받는다.
   */
  private async openForm(
    url: string,
    kind: string,
  ): Promise<{ $: cheerio.CheerioAPI; cookie: string | null }> {
    for (let attempt = 1; ; attempt++) {
      const { html, cookie } = await this.request(url);
      const $ = cheerio.load(html);
      if ($('#__VIEWSTATE').val() && $('#__EVENTVALIDATION').val()) {
        return { $, cookie };
      }
      if (attempt >= 2) {
        throw new Error(`KBO ${kind} page is missing ASP.NET form state`);
      }
      this.logger.warn(
        `KBO ${kind} page is missing ASP.NET form state, retrying once`,
      );
      await delay(RETRY_DELAY_MS);
    }
  }

  private collectRows<T>(
    $: cheerio.CheerioAPI,
    parse: RowParser<T>,
    rows: T[],
    kind: string,
  ): void {
    for (const cells of readTableCells($)) {
      try {
        rows.push(parse(cells));
      } catch (error) {
        this.logger.warn(
          `Skipping malformed ${kind} row (player=${cells[1] ?? '?'}): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  private async postback(
    url: string,
    form: URLSearchParams,
    cookie: string | null,
    seasonYear: number,
    kind: string,
  ): Promise<cheerio.CheerioAPI> {
    const { html } = await this.request(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: url,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: form.toString(),
    });
    const $ = cheerio.load(html);
    assertPageSeason(
      $,
      SEASON_STATS_SEASON_SELECT_ID,
      seasonYear,
      `KBO ${kind}`,
    );
    return $;
  }

  private async request(
    url: string,
    init: {
      method?: string;
      headers?: Record<string, string>;
      body?: string;
    } = {},
  ): Promise<{ html: string; cookie: string | null }> {
    try {
      return await requestOnce(url, init);
    } catch (error) {
      this.logger.warn(
        `KBO record request failed (${init.method ?? 'GET'} ${url}), retrying once: ${error instanceof Error ? error.message : String(error)}`,
      );
      await delay(RETRY_DELAY_MS);
      return requestOnce(url, init);
    }
  }
}

async function requestOnce(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string },
): Promise<{ html: string; cookie: string | null }> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(SCRAPE_REQUEST_TIMEOUT_MS),
    headers: { 'User-Agent': 'Mozilla/5.0', ...init.headers },
  });
  if (!response.ok) {
    throw new Error(`KBO record request failed: ${response.status}`);
  }
  const setCookie = response.headers.get('set-cookie');
  return {
    html: await response.text(),
    cookie: setCookie ? setCookie.split(';')[0] : null,
  };
}

/**
 * 받은 페이지의 숨은 값과 드롭다운 선택값을 그대로 담아 ASP.NET postback 폼을 만든다.
 * `overrides`로 바꿀 값(팀, 시리즈, 쪽)을 덮어쓴다.
 */
export function buildPostbackForm(
  $: cheerio.CheerioAPI,
  eventTarget: string,
  overrides: Record<string, string>,
): URLSearchParams {
  const form = new URLSearchParams();
  $('input[type=hidden]').each((_, element) => {
    const name = $(element).attr('name');
    if (name) form.set(name, ($(element).val() as string | undefined) ?? '');
  });
  $('select').each((_, element) => {
    const name = $(element).attr('name');
    if (!name) return;
    const options = $(element).find('option');
    const selected = options.filter('[selected]').first();
    form.set(
      name,
      (selected.length > 0 ? selected : options.first()).attr('value') ?? '',
    );
  });
  form.set('__EVENTTARGET', eventTarget);
  form.set('__EVENTARGUMENT', '');
  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }
  return form;
}

/**
 * 쪽 번호 링크(`ucPager$btnNoN`) 중 지금 쪽(`class="on"`)이 아닌 것의 postback 대상을 순서대로
 * 돌려준다. 첫 쪽에서 부르면 둘째 쪽부터의 대상이다.
 */
export function findPageTargets($: cheerio.CheerioAPI): string[] {
  const targets: string[] = [];
  $('.paging a').each((_, element) => {
    const id = $(element).attr('id') ?? '';
    if (!/ucPager_btnNo\d+$/.test(id) || $(element).hasClass('on')) return;
    const match = /__doPostBack\('([^']+)'/.exec($(element).attr('href') ?? '');
    if (match) targets.push(match[1]);
  });
  return targets;
}

/** 표의 줄을 칸 글자로 읽는다. 선수가 없는 팀의 "기록이 없습니다" 같은 한 칸짜리 줄은 뺀다. */
export function readTableCells($: cheerio.CheerioAPI): string[][] {
  return $('table.tData01 tbody tr')
    .toArray()
    .map((row) =>
      $(row)
        .find('td')
        .toArray()
        .map((cell) => $(cell).text().trim()),
    )
    .filter((cells) => cells.length > 1);
}

/** Basic1: 순위, 선수명, 팀명, AVG, G, PA, AB, R, H, 2B, 3B, HR, TB, RBI, SAC, SF */
export function parseBattingBasicCells(cells: string[]): BattingBasicRow {
  assertCellCount(cells, 16);
  const [
    rank,
    playerName,
    teamShortName,
    avg,
    games,
    pa,
    ab,
    runs,
    hits,
    doubles,
    triples,
    homeRuns,
    totalBases,
    rbi,
    sac,
    sf,
  ] = cells;
  const team = resolveKboTeam(teamShortName);
  return {
    teamCode: team.code,
    teamName: team.fullName,
    playerName,
    rank: toStrictInt(rank, 'rank'),
    battingAverage: toRateStatOrNull(avg),
    games: toStrictInt(games, 'games'),
    plateAppearances: toStrictInt(pa, 'plateAppearances'),
    atBats: toStrictInt(ab, 'atBats'),
    runs: toStrictInt(runs, 'runs'),
    hits: toStrictInt(hits, 'hits'),
    doubles: toStrictInt(doubles, 'doubles'),
    triples: toStrictInt(triples, 'triples'),
    homeRuns: toStrictInt(homeRuns, 'homeRuns'),
    totalBases: toStrictInt(totalBases, 'totalBases'),
    rbi: toStrictInt(rbi, 'rbi'),
    sacrificeHits: toStrictInt(sac, 'sacrificeHits'),
    sacrificeFlies: toStrictInt(sf, 'sacrificeFlies'),
  };
}

/** Basic2: 순위, 선수명, 팀명, AVG, BB, IBB, HBP, SO, GDP, SLG, OBP, OPS, MH, RISP, PH-BA */
export function parseBattingDetailCells(cells: string[]): BattingDetailRow {
  assertCellCount(cells, 14);
  const [
    ,
    playerName,
    teamShortName,
    avg,
    walks,
    intentionalWalks,
    hitByPitch,
    strikeouts,
    gdp,
    slg,
    obp,
    ops,
    ,
    risp,
  ] = cells;
  return {
    teamCode: resolveKboTeam(teamShortName).code,
    playerName,
    battingAverage: toRateStatOrNull(avg),
    walks: toStrictInt(walks, 'walks'),
    intentionalWalks: toStrictInt(intentionalWalks, 'intentionalWalks'),
    hitByPitch: toStrictInt(hitByPitch, 'hitByPitch'),
    strikeouts: toStrictInt(strikeouts, 'strikeouts'),
    groundedIntoDoublePlays: toStrictInt(gdp, 'groundedIntoDoublePlays'),
    sluggingPct: toRateStatOrNull(slg),
    onBasePct: toRateStatOrNull(obp),
    ops: toRateStatOrNull(ops),
    scoringPositionAvg: toRateStatOrNull(risp),
  };
}

/** Runner Basic: 순위, 선수명, 팀명, G, SBA, SB, CS, SB%, OOB, PKO */
export function parseRunningCells(cells: string[]): RunningRow {
  assertCellCount(cells, 7);
  const [, playerName, teamShortName, games, , stolenBases, caughtStealing] =
    cells;
  return {
    teamCode: resolveKboTeam(teamShortName).code,
    playerName,
    games: toStrictInt(games, 'games'),
    stolenBases: toStrictInt(stolenBases, 'stolenBases'),
    caughtStealing: toStrictInt(caughtStealing, 'caughtStealing'),
  };
}

/** PitcherBasic Basic1: 순위, 선수명, 팀명, ERA, G, W, L, SV, HLD, WPCT, IP, H, HR, BB, HBP, SO, R, ER, WHIP */
export function parsePitchingCells(cells: string[]): ScrapedSeasonPitchingStat {
  assertCellCount(cells, 19);
  const [
    rank,
    playerName,
    teamShortName,
    era,
    games,
    wins,
    losses,
    saves,
    holds,
    winPct,
    inningsRaw,
    hitsAllowed,
    homeRunsAllowed,
    walksAllowed,
    hitByPitch,
    strikeoutsPitched,
    runsAllowed,
    earnedRuns,
    whip,
  ] = cells;
  const team = resolveKboTeam(teamShortName);
  const inningsPitched = parseInningsPitched(inningsRaw);
  if (!inningsPitched) {
    throw new Error(`Invalid innings pitched value: "${inningsRaw}"`);
  }
  return {
    teamCode: team.code,
    teamName: team.fullName,
    playerName,
    rank: toStrictInt(rank, 'rank'),
    era: toRateStatOrNull(era),
    games: toStrictInt(games, 'games'),
    wins: toStrictInt(wins, 'wins'),
    losses: toStrictInt(losses, 'losses'),
    saves: toStrictInt(saves, 'saves'),
    holds: toStrictInt(holds, 'holds'),
    winPct: toRateStatOrNull(winPct),
    inningsPitched,
    hitsAllowed: toStrictInt(hitsAllowed, 'hitsAllowed'),
    homeRunsAllowed: toStrictInt(homeRunsAllowed, 'homeRunsAllowed'),
    walksAllowed: toStrictInt(walksAllowed, 'walksAllowed'),
    hitByPitch: toStrictInt(hitByPitch, 'hitByPitch'),
    strikeoutsPitched: toStrictInt(strikeoutsPitched, 'strikeoutsPitched'),
    runsAllowed: toStrictInt(runsAllowed, 'runsAllowed'),
    earnedRuns: toStrictInt(earnedRuns, 'earnedRuns'),
    whip: toRateStatOrNull(whip),
  };
}

const EMPTY_DETAIL: { [K in keyof BattingDetailValues]: null } = {
  walks: null,
  intentionalWalks: null,
  hitByPitch: null,
  strikeouts: null,
  groundedIntoDoublePlays: null,
  sluggingPct: null,
  onBasePct: null,
  ops: null,
  scoringPositionAvg: null,
};

/**
 * Basic1 행에 Basic2·주루 행을 (팀, 선수명)으로 붙인다. 같은 팀 동명이인처럼 한 키에 후보가
 * 여럿이면 Basic2는 타율, 주루는 경기 수가 같은 행을 고르고, 그래도 정할 수 없으면 비워 둔다.
 */
export function mergeBattingRows(
  basic: readonly BattingBasicRow[],
  detail: readonly BattingDetailRow[],
  running: readonly RunningRow[],
): {
  stats: ScrapedSeasonBattingStat[];
  missingDetail: number;
  missingRunning: number;
} {
  const detailByKey = groupByStatKey(detail);
  const runningByKey = groupByStatKey(running);
  let missingDetail = 0;
  let missingRunning = 0;

  const stats = basic.map((row) => {
    const key = toStatKey(row.teamCode, row.playerName);
    const detailRow = pickCandidate(
      detailByKey.get(key),
      (candidate) => candidate.battingAverage === row.battingAverage,
    );
    const runningRow = pickCandidate(
      runningByKey.get(key),
      (candidate) => candidate.games === row.games,
    );
    if (!detailRow) missingDetail++;
    if (!runningRow) missingRunning++;
    return {
      ...row,
      ...(detailRow
        ? {
            walks: detailRow.walks,
            intentionalWalks: detailRow.intentionalWalks,
            hitByPitch: detailRow.hitByPitch,
            strikeouts: detailRow.strikeouts,
            groundedIntoDoublePlays: detailRow.groundedIntoDoublePlays,
            sluggingPct: detailRow.sluggingPct,
            onBasePct: detailRow.onBasePct,
            ops: detailRow.ops,
            scoringPositionAvg: detailRow.scoringPositionAvg,
          }
        : EMPTY_DETAIL),
      stolenBases: runningRow?.stolenBases ?? null,
      caughtStealing: runningRow?.caughtStealing ?? null,
    };
  });
  return { stats, missingDetail, missingRunning };
}

function groupByStatKey<T extends { teamCode: string; playerName: string }>(
  rows: readonly T[],
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const key = toStatKey(row.teamCode, row.playerName);
    map.set(key, [...(map.get(key) ?? []), row]);
  }
  return map;
}

function pickCandidate<T>(
  candidates: readonly T[] | undefined,
  matches: (candidate: T) => boolean,
): T | null {
  if (!candidates || candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  const matched = candidates.filter(matches);
  return matched.length === 1 ? matched[0] : null;
}

function assertCellCount(cells: readonly string[], min: number): void {
  if (cells.length < min) {
    throw new Error(`Expected at least ${min} cells, got ${cells.length}`);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function toStatKey(teamCode: string, playerName: string): string {
  return `${teamCode}|${playerName}`;
}

interface DedupableSeasonStat {
  teamCode: string;
  playerName: string;
  rank: number;
  games: number;
}

/**
 * 시즌 기록은 (시즌, 팀, 선수명)으로 저장하므로 같은 키가 한 배치에 두 번 들어가면 일괄 upsert가
 * `ON CONFLICT DO UPDATE command cannot affect row a second time`으로 실패한다. 같은 팀의
 * 동명이인은 KBO 표에 두 줄로 나온다(2026년 투수: 삼성 이승현, 한화 박준영). 지금 키로는 둘을
 * 함께 저장할 수 없어 경기 수가 많은 선수 하나만 남기고, 버린 행은 `onDuplicate`로 알린다.
 * 순서는 처음 나온 위치를 유지한다.
 */
export function dedupeByStatKey<T extends DedupableSeasonStat>(
  stats: readonly T[],
  onDuplicate: (kept: T, dropped: T) => void = () => undefined,
): T[] {
  const indexByKey = new Map<string, number>();
  const result: T[] = [];
  for (const stat of stats) {
    const key = toStatKey(stat.teamCode, stat.playerName);
    const index = indexByKey.get(key);
    if (index === undefined) {
      indexByKey.set(key, result.length);
      result.push(stat);
      continue;
    }
    const existing = result[index];
    if (stat.games > existing.games) {
      result[index] = stat;
      onDuplicate(stat, existing);
    } else {
      onDuplicate(existing, stat);
    }
  }
  return result;
}

/**
 * KBO는 이닝/타석이 없어 산출할 수 없는 비율 스탯(평균자책점, 승률, WHIP, 타율)을
 * 숫자 대신 "-"로 표시한다. decimal 컬럼에 그대로 넣으면 DB 에러가 나므로 null로 정규화한다.
 */
function toRateStatOrNull(text: string): string | null {
  return text === '-' || text === '' ? null : text;
}

function toStrictInt(text: string, field: string): number {
  const value = Number(text);
  if (text === '' || Number.isNaN(value)) {
    throw new Error(`Invalid numeric value for ${field}: "${text}"`);
  }
  return value;
}
