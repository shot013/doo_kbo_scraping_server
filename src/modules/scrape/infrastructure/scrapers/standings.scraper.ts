import { Injectable, Logger } from '@nestjs/common';
import * as cheerio from 'cheerio';
import { resolveKboTeam } from '../../../../common/kbo/kbo-team';
import { assertPageSeason } from './kbo-page-season';
import { SCRAPE_REQUEST_TIMEOUT_MS } from './scrape-request';

export const STANDINGS_SOURCE_URL =
  'https://www.koreabaseball.com/Record/TeamRank/TeamRank.aspx';
export const STANDINGS_SEASON_SELECT_ID =
  'cphContents_cphContents_cphContents_ddlYear';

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

  /** 페이지가 보여 주는 시즌이 seasonYear가 아니면 저장하지 않도록 오류를 던진다. */
  async scrape(seasonYear: number): Promise<ScrapedStanding[]> {
    const response = await fetch(STANDINGS_SOURCE_URL, {
      signal: AbortSignal.timeout(SCRAPE_REQUEST_TIMEOUT_MS),
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (!response.ok) {
      throw new Error(`KBO standings request failed: ${response.status}`);
    }

    const html = await response.text();
    const $ = cheerio.load(html);
    assertPageSeason(
      $,
      STANDINGS_SEASON_SELECT_ID,
      seasonYear,
      'KBO standings',
    );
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
}

function toStrictInt(text: string, field: string): number {
  const value = Number(text);
  if (text === '' || Number.isNaN(value)) {
    throw new Error(`Invalid numeric value for ${field}: "${text}"`);
  }
  return value;
}
