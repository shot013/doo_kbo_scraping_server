import { Injectable, Logger } from '@nestjs/common';
import { KBO_TEAMS } from '../../../../common/kbo/kbo-team';
import {
  COLLECTED_TRANSACTION_CATEGORIES,
  PlayerTransactionData,
} from '../../../player-movements/domain/entities/player-transaction.entity';
import { SCRAPE_REQUEST_TIMEOUT_MS } from './scrape-request';

export const PLAYER_TRANSACTION_SOURCE_URL =
  'https://www.koreabaseball.com/Player/Trade.aspx';
export const PLAYER_TRANSACTION_AJAX_URL =
  'https://www.koreabaseball.com/ws/Player.asmx/GetTradeList';

/** 한 번에 받는 줄 수. 2026년 가장 많은 항목(소속선수 추가 등록)이 한 해 81줄이라 보통 항목마다 한 번이면 된다. */
export const PLAYER_TRANSACTION_PAGE_SIZE = 100;
/** robots.txt가 자동 수집을 막아 둔 사이트라 요청 수를 작게 유지하고 요청 사이를 넉넉히 띄운다. */
const REQUEST_DELAY_MS = 1000;
const RETRY_DELAY_MS = 3000;
/** 응답의 totalCnt가 이상해도 끝없이 넘기지 않게 항목마다 이만큼만 넘긴다. */
const MAX_PAGES_PER_CATEGORY = 10;
const SUCCESS_CODE = '100';

const TEAM_CODE_BY_SHORT_NAME = new Map(
  KBO_TEAMS.map((team) => [team.shortName, team.code]),
);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const PLAYER_PATTERN = /^(.*?)\s*\(([^()]*)\)$/;

export type ScrapedPlayerTransaction = PlayerTransactionData;

interface TradeListCell {
  Text?: unknown;
}

export interface TradeListPage {
  rows: ScrapedPlayerTransaction[];
  totalCount: number;
  /** 표에는 있지만 날짜나 팀을 읽지 못해 버린 줄 수. */
  skipped: number;
}

/**
 * GetTradeList 응답(JSON) 한 쪽을 읽는다. 열은 날짜, 항목, 팀, 선수(포지션), 비고다.
 * code가 "100"이 아니거나 rows가 배열이 아니면 페이지 구조가 바뀐 것으로 보고 던진다.
 */
export function parseTradeListPage(
  data: unknown,
  categoryCode: number,
): TradeListPage {
  const body = (data ?? {}) as {
    code?: unknown;
    rows?: unknown;
    totalCnt?: unknown;
  };
  if (body.code !== SUCCESS_CODE || !Array.isArray(body.rows)) {
    throw new Error(
      `Unexpected KBO trade list response (bdSc=${categoryCode}): code=${String(body.code)}`,
    );
  }
  const totalCount = Number(body.totalCnt);
  const rows: ScrapedPlayerTransaction[] = [];
  let skipped = 0;
  for (const item of body.rows as { row?: unknown }[]) {
    const parsed = parseTradeListRow(item?.row, categoryCode);
    if (parsed) rows.push(parsed);
    else skipped++;
  }
  return {
    rows,
    totalCount: Number.isFinite(totalCount) ? totalCount : rows.length,
    skipped,
  };
}

function parseTradeListRow(
  cells: unknown,
  categoryCode: number,
): ScrapedPlayerTransaction | null {
  if (!Array.isArray(cells) || cells.length < 5) return null;
  const [date, category, team, player, note] = (cells as TradeListCell[]).map(
    cellText,
  );
  const teamCode = TEAM_CODE_BY_SHORT_NAME.get(team);
  if (!DATE_PATTERN.test(date) || !teamCode || player === '') return null;
  const { playerName, position } = splitPlayer(player);
  return {
    announcedOn: date,
    categoryCode,
    categoryName: category,
    teamCode,
    playerName,
    position,
    note,
  };
}

/** "임지열(외야수)" → 이름과 포지션. 괄호가 없으면 포지션은 빈 문자열. */
export function splitPlayer(text: string): {
  playerName: string;
  position: string;
} {
  const match = PLAYER_PATTERN.exec(text);
  return match
    ? { playerName: match[1].trim(), position: match[2].trim() }
    : { playerName: text, position: '' };
}

function cellText(cell: TradeListCell | undefined): string {
  const text = typeof cell?.Text === 'string' ? cell.Text : '';
  return text.replace(/<[^>]+>/g, '').trim();
}

/**
 * KBO 선수 이동 현황(KAN-113). 페이지의 표를 채우는 GetTradeList를 항목별로 차례로 부른다.
 * 항목을 비워 두면 서버가 오류를 내서 항목마다 요청해야 한다(2026-12-01 확인).
 */
@Injectable()
export class PlayerTransactionScraper {
  private readonly logger = new Logger(PlayerTransactionScraper.name);

  /** years는 KBO 표의 연도(달력 연도)다. 모든 요청을 한 줄로 세워 1초씩 띄운다. */
  async scrape(years: number[]): Promise<ScrapedPlayerTransaction[]> {
    const result: ScrapedPlayerTransaction[] = [];
    let skipped = 0;
    let first = true;
    for (const year of years) {
      for (const categoryCode of COLLECTED_TRANSACTION_CATEGORIES) {
        for (let pageNo = 1; pageNo <= MAX_PAGES_PER_CATEGORY; pageNo++) {
          if (!first) await delay(REQUEST_DELAY_MS);
          first = false;
          const page = parseTradeListPage(
            await this.fetchWithRetry(year, categoryCode, pageNo),
            categoryCode,
          );
          result.push(...page.rows);
          skipped += page.skipped;
          const received = (pageNo - 1) * PLAYER_TRANSACTION_PAGE_SIZE;
          if (
            page.rows.length + page.skipped === 0 ||
            received + page.rows.length + page.skipped >= page.totalCount
          ) {
            break;
          }
        }
      }
    }
    if (skipped > 0) {
      this.logger.warn(`Skipped ${skipped} unreadable KBO trade rows`);
    }
    this.logger.log(
      `Scraped ${result.length} KBO player transactions for ${years.join(',')}`,
    );
    return result;
  }

  private async fetchWithRetry(
    year: number,
    categoryCode: number,
    pageNo: number,
  ): Promise<unknown> {
    try {
      return await this.fetchPage(year, categoryCode, pageNo);
    } catch (error) {
      this.logger.warn(
        `KBO trade list request failed (year=${year}, bdSc=${categoryCode}, page=${pageNo}), retrying once: ${error instanceof Error ? error.message : String(error)}`,
      );
      await delay(RETRY_DELAY_MS);
      return this.fetchPage(year, categoryCode, pageNo);
    }
  }

  private async fetchPage(
    year: number,
    categoryCode: number,
    pageNo: number,
  ): Promise<unknown> {
    const body = new URLSearchParams({
      seasonId: String(year),
      monthId: '0',
      bdSc: String(categoryCode),
      teamName: '',
      searchIf: '',
      pageNo: String(pageNo),
      listCount: String(PLAYER_TRANSACTION_PAGE_SIZE),
    });
    const response = await fetch(PLAYER_TRANSACTION_AJAX_URL, {
      signal: AbortSignal.timeout(SCRAPE_REQUEST_TIMEOUT_MS),
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        Referer: PLAYER_TRANSACTION_SOURCE_URL,
        'User-Agent': 'Mozilla/5.0',
      },
      body: body.toString(),
    });
    if (!response.ok) {
      throw new Error(`KBO trade list request failed: ${response.status}`);
    }
    return (await response.json()) as unknown;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
