import { Injectable, Logger } from '@nestjs/common';
import * as cheerio from 'cheerio';
import { resolveKboTeam } from '../../../../common/kbo/kbo-team';
import { assertPageSeason, selectedSeason } from './kbo-page-season';
import { buildPostbackForm } from './season-stats.scraper';
import { SCRAPE_REQUEST_TIMEOUT_MS } from './scrape-request';

export const STANDINGS_SOURCE_URL =
  'https://www.koreabaseball.com/Record/TeamRank/TeamRank.aspx';
export const STANDINGS_SEASON_SELECT_ID =
  'cphContents_cphContents_cphContents_ddlYear';
const STANDINGS_YEAR_FIELD =
  'ctl00$ctl00$ctl00$cphContents$cphContents$cphContents$ddlYear';
const SEASON_POSTBACK_DELAY_MS = 1000;

export interface ScrapedStanding {
  teamCode: string;
  teamName: string;
  rank: number;
  gamesPlayed: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: string;
  gamesBehind: string | null;
  streak: string | null;
  last10: string | null;
  homeRecord: string | null;
  awayRecord: string | null;
}

@Injectable()
export class StandingsScraper {
  private readonly logger = new Logger(StandingsScraper.name);

  /**
   * 페이지가 보여 주는 시즌이 seasonYear가 아니면 저장하지 않도록 오류를 던진다.
   * 지난 시즌(백필)은 연도 드롭다운을 postback해 그 시즌의 순위를 받는다.
   */
  async scrape(seasonYear: number): Promise<ScrapedStanding[]> {
    const $ = await this.loadPage(seasonYear);
    const standings: ScrapedStanding[] = [];

    $('table.tData')
      .first()
      .find('tbody tr')
      .each((_, row) => {
        const cells = $(row)
          .find('td')
          .toArray()
          .map((cell) => $(cell).text().trim());
        if (cells.length < 12) return;

        const [
          rank,
          teamShortName,
          gamesPlayed,
          wins,
          losses,
          draws,
          winRate,
          gamesBehind,
          last10,
          streak,
          homeRecord,
          awayRecord,
        ] = cells;

        try {
          const team = resolveKboTeam(teamShortName);
          standings.push({
            teamCode: team.code,
            teamName: team.fullName,
            rank: toStrictInt(rank, 'rank'),
            gamesPlayed: toStrictInt(gamesPlayed, 'gamesPlayed'),
            wins: toStrictInt(wins, 'wins'),
            losses: toStrictInt(losses, 'losses'),
            draws: toStrictInt(draws, 'draws'),
            winRate,
            gamesBehind: gamesBehind === '0' ? '0.0' : gamesBehind,
            streak: streak || null,
            last10: last10 || null,
            homeRecord: homeRecord || null,
            awayRecord: awayRecord || null,
          });
        } catch (error) {
          this.logger.warn(
            `Skipping malformed standings row (team=${teamShortName}): ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      });

    this.logger.log(`Scraped ${standings.length} standings rows`);
    return standings;
  }

  private async loadPage(seasonYear: number): Promise<cheerio.CheerioAPI> {
    const first = await fetchPage();
    let $ = first.$;
    if (selectedSeason($, STANDINGS_SEASON_SELECT_ID) !== seasonYear) {
      await new Promise((resolve) =>
        setTimeout(resolve, SEASON_POSTBACK_DELAY_MS),
      );
      const form = buildPostbackForm($, STANDINGS_YEAR_FIELD, {
        [STANDINGS_YEAR_FIELD]: String(seasonYear),
      });
      $ = (
        await fetchPage({
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Referer: STANDINGS_SOURCE_URL,
            ...(first.cookie ? { Cookie: first.cookie } : {}),
          },
          body: form.toString(),
        })
      ).$;
    }
    assertPageSeason(
      $,
      STANDINGS_SEASON_SELECT_ID,
      seasonYear,
      'KBO standings',
    );
    return $;
  }
}

async function fetchPage(
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
): Promise<{ $: cheerio.CheerioAPI; cookie: string | null }> {
  const response = await fetch(STANDINGS_SOURCE_URL, {
    ...init,
    signal: AbortSignal.timeout(SCRAPE_REQUEST_TIMEOUT_MS),
    headers: { 'User-Agent': 'Mozilla/5.0', ...init.headers },
  });
  if (!response.ok) {
    throw new Error(`KBO standings request failed: ${response.status}`);
  }
  const setCookie = response.headers.get('set-cookie');
  return {
    $: cheerio.load(await response.text()),
    cookie: setCookie ? setCookie.split(';')[0] : null,
  };
}

function toStrictInt(text: string, field: string): number {
  const value = Number(text);
  if (text === '' || Number.isNaN(value)) {
    throw new Error(`Invalid numeric value for ${field}: "${text}"`);
  }
  return value;
}
