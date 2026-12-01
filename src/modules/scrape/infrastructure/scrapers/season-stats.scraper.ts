import { Injectable, Logger } from '@nestjs/common';
import * as cheerio from 'cheerio';
import { parseInningsPitched } from '../../../../common/kbo/innings';
import { KBO_TEAMS, resolveKboTeam } from '../../../../common/kbo/kbo-team';
import { assertPageSeason } from './kbo-page-season';
import { SCRAPE_REQUEST_TIMEOUT_MS } from './scrape-request';

export const SEASON_HITTER_SOURCE_URL =
  'https://www.koreabaseball.com/Record/Player/HitterBasic/Basic1.aspx';
export const SEASON_PITCHER_SOURCE_URL =
  'https://www.koreabaseball.com/Record/Player/PitcherBasic/Basic1.aspx';

const FORM_PREFIX = 'ctl00$ctl00$ctl00$cphContents$cphContents$cphContents$';
const FORM_ID_PREFIX = 'cphContents_cphContents_cphContents_';
export const SEASON_STATS_SEASON_SELECT_ID = `${FORM_ID_PREFIX}ddlSeason_ddlSeason`;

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

/**
 * KBO 공식 기록실(HitterBasic/PitcherBasic Basic1.aspx)은 필터 없이 GET 요청하면 정렬 기준
 * 통계(타율/평균자책점) 규정타석·규정이닝을 충족한 선수만 노출해, 충족자가 없는 팀은 결과에서
 * 통째로 빠진다(예: 시즌 초 규정이닝 미달 팀). 팀 선택 필터(ddlTeam)로 10개 구단을 순회하며
 * POST 요청을 보내면 규정 충족 여부와 무관하게 해당 팀의 전체 선수 목록을 받을 수 있어,
 * 이 방식으로 팀별 전체 로스터를 수집한다. 이 경우 `rank`는 리그 전체 순위가 아니라
 * 각 팀 내에서의 나열 순서(평균자책점/타율 기준 오름차순)를 의미한다.
 */
@Injectable()
export class SeasonStatsScraper {
  private readonly logger = new Logger(SeasonStatsScraper.name);

  async scrapeBatting(seasonYear: number): Promise<ScrapedSeasonBattingStat[]> {
    const stats: ScrapedSeasonBattingStat[] = [];

    for (const [index, team] of KBO_TEAMS.entries()) {
      if (index > 0) {
        await delay(500);
      }
      const $ = await this.fetchTeamTable(
        SEASON_HITTER_SOURCE_URL,
        team.code,
        seasonYear,
      );
      this.parseBattingRows($, stats);
    }

    this.logger.log(`Scraped ${stats.length} season batting stat rows`);
    return dedupeByStatKey(stats, (kept, dropped) =>
      this.logDuplicate('batting', kept, dropped),
    );
  }

  private parseBattingRows(
    $: cheerio.CheerioAPI,
    stats: ScrapedSeasonBattingStat[],
  ): void {
    $('table.tData01 tbody tr').each((_, row) => {
      const cells = $(row)
        .find('td')
        .toArray()
        .map((cell) => $(cell).text().trim());
      if (cells.length < 16) return;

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

      try {
        const team = resolveKboTeam(teamShortName);
        stats.push({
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
        });
      } catch (error) {
        this.logger.warn(
          `Skipping malformed season batting row (player=${playerName}): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
  }

  /**
   * 팀 필터 없이 기본 GET으로 받으면 KBO가 규정타석을 충족한 선수만 이미 타율순으로
   * 정렬해 내려준다. /records 리더보드는 team별 순회 스크래핑(scrapeBatting)의
   * team-local rank가 아니라 이 목록에 포함된 선수만 "규정타석 충족"으로 표시하기 위해
   * teamCode+선수명 키만 뽑아 쓴다.
   */
  async scrapeQualifiedBattingKeys(seasonYear: number): Promise<Set<string>> {
    const $ = await this.fetchDefaultTable(
      SEASON_HITTER_SOURCE_URL,
      seasonYear,
    );
    const stats: ScrapedSeasonBattingStat[] = [];
    this.parseBattingRows($, stats);
    return new Set(
      stats.map((stat) => toStatKey(stat.teamCode, stat.playerName)),
    );
  }

  /**
   * 규정이닝을 충족한 투수만 골라내는 pitching 버전. {@link scrapeQualifiedBattingKeys} 참고.
   */
  async scrapeQualifiedPitchingKeys(seasonYear: number): Promise<Set<string>> {
    const $ = await this.fetchDefaultTable(
      SEASON_PITCHER_SOURCE_URL,
      seasonYear,
    );
    const stats: ScrapedSeasonPitchingStat[] = [];
    this.parsePitchingRows($, stats);
    return new Set(
      stats.map((stat) => toStatKey(stat.teamCode, stat.playerName)),
    );
  }

  private async fetchDefaultTable(
    url: string,
    seasonYear: number,
  ): Promise<cheerio.CheerioAPI> {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(SCRAPE_REQUEST_TIMEOUT_MS),
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (!response.ok) {
      throw new Error(`KBO season stats request failed: ${response.status}`);
    }
    const $ = cheerio.load(await response.text());
    assertPageSeason(
      $,
      SEASON_STATS_SEASON_SELECT_ID,
      seasonYear,
      'KBO season stats',
    );
    return $;
  }

  async scrapePitching(
    seasonYear: number,
  ): Promise<ScrapedSeasonPitchingStat[]> {
    const stats: ScrapedSeasonPitchingStat[] = [];

    for (const [index, team] of KBO_TEAMS.entries()) {
      if (index > 0) {
        await delay(500);
      }
      const $ = await this.fetchTeamTable(
        SEASON_PITCHER_SOURCE_URL,
        team.code,
        seasonYear,
      );
      this.parsePitchingRows($, stats);
    }

    this.logger.log(`Scraped ${stats.length} season pitching stat rows`);
    return dedupeByStatKey(stats, (kept, dropped) =>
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

  private parsePitchingRows(
    $: cheerio.CheerioAPI,
    stats: ScrapedSeasonPitchingStat[],
  ): void {
    $('table.tData01 tbody tr').each((_, row) => {
      const cells = $(row)
        .find('td')
        .toArray()
        .map((cell) => $(cell).text().trim());
      if (cells.length < 19) return;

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

      try {
        const team = resolveKboTeam(teamShortName);
        const inningsPitched = parseInningsPitched(inningsRaw);
        if (!inningsPitched) {
          throw new Error(`Invalid innings pitched value: "${inningsRaw}"`);
        }
        stats.push({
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
          strikeoutsPitched: toStrictInt(
            strikeoutsPitched,
            'strikeoutsPitched',
          ),
          runsAllowed: toStrictInt(runsAllowed, 'runsAllowed'),
          earnedRuns: toStrictInt(earnedRuns, 'earnedRuns'),
          whip: toRateStatOrNull(whip),
        });
      } catch (error) {
        this.logger.warn(
          `Skipping malformed season pitching row (player=${playerName}): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
  }

  /**
   * `ddlTeam` 필터를 특정 팀으로 선택한 뒤 postback(POST)해서, 규정 충족 여부와 무관하게
   * 그 팀의 전체 선수 목록을 받아온다. 시즌/시리즈(정규시즌 등)는 KBO 사이트의 기본 선택값을
   * 그대로 이어받는다.
   */
  private async fetchTeamTable(
    url: string,
    teamCode: string,
    seasonYear: number,
  ): Promise<cheerio.CheerioAPI> {
    const getResponse = await fetch(url, {
      signal: AbortSignal.timeout(SCRAPE_REQUEST_TIMEOUT_MS),
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (!getResponse.ok) {
      throw new Error(`KBO season stats request failed: ${getResponse.status}`);
    }
    const getHtml = await getResponse.text();
    const $get = cheerio.load(getHtml);
    const viewState = $get('#__VIEWSTATE').val() as string | undefined;
    const viewStateGenerator = $get('#__VIEWSTATEGENERATOR').val() as
      string | undefined;
    const eventValidation = $get('#__EVENTVALIDATION').val() as
      string | undefined;
    const sessionCookie = getResponse.headers.get('set-cookie');
    if (!viewState || !eventValidation) {
      throw new Error('KBO season stats page is missing ASP.NET form state');
    }
    const seasonValue =
      $get(`#${FORM_ID_PREFIX}ddlSeason_ddlSeason option[selected]`).attr(
        'value',
      ) ?? '';
    const seriesValue =
      $get(`#${FORM_ID_PREFIX}ddlSeries_ddlSeries option[selected]`).attr(
        'value',
      ) ?? '0';
    const hfPage = ($get(`#${FORM_ID_PREFIX}hfPage`).val() as string) ?? '1';
    const hfOrderByCol =
      ($get(`#${FORM_ID_PREFIX}hfOrderByCol`).val() as string) ?? '';
    const hfOrderBy =
      ($get(`#${FORM_ID_PREFIX}hfOrderBy`).val() as string) ?? '';

    const form = new URLSearchParams();
    form.set('__EVENTTARGET', `${FORM_PREFIX}ddlTeam$ddlTeam`);
    form.set('__EVENTARGUMENT', '');
    form.set('__LASTFOCUS', '');
    form.set('__VIEWSTATE', viewState);
    form.set('__VIEWSTATEGENERATOR', viewStateGenerator ?? '');
    form.set('__EVENTVALIDATION', eventValidation);
    form.set(`${FORM_PREFIX}ddlSeason$ddlSeason`, seasonValue);
    form.set(`${FORM_PREFIX}ddlSeries$ddlSeries`, seriesValue);
    form.set(`${FORM_PREFIX}ddlTeam$ddlTeam`, teamCode);
    form.set(`${FORM_PREFIX}ddlSituation$ddlSituation`, '');
    form.set(`${FORM_PREFIX}ddlSituationDetail$ddlSituationDetail`, '');
    form.set(`${FORM_PREFIX}hfPage`, hfPage);
    form.set(`${FORM_PREFIX}hfOrderByCol`, hfOrderByCol);
    form.set(`${FORM_PREFIX}hfOrderBy`, hfOrderBy);

    const postResponse = await fetch(url, {
      signal: AbortSignal.timeout(SCRAPE_REQUEST_TIMEOUT_MS),
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: url,
        ...(sessionCookie ? { Cookie: sessionCookie.split(';')[0] } : {}),
      },
      body: form.toString(),
    });
    if (!postResponse.ok) {
      throw new Error(
        `KBO season stats team filter submit failed: ${postResponse.status}`,
      );
    }
    const postHtml = await postResponse.text();
    const $post = cheerio.load(postHtml);
    assertPageSeason(
      $post,
      SEASON_STATS_SEASON_SELECT_ID,
      seasonYear,
      'KBO season stats',
    );
    return $post;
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
