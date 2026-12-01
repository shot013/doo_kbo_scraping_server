import { Injectable, Logger } from '@nestjs/common';
import { toKst } from '../../../common/kbo/kst';
import { PlayerMovementsService } from '../../player-movements/application/player-movements.service';
import { PlayerTransactionData } from '../../player-movements/domain/entities/player-transaction.entity';
import { ScrapeSourceHealthService } from '../../scrape-source-health/application/scrape-source-health.service';
import { ScrapeStatus } from '../../scrape-source-health/domain/entities/scrape-source-health.entity';
import {
  PLAYER_TRANSACTION_SOURCE_URL,
  PlayerTransactionScraper,
} from '../infrastructure/scrapers/player-transaction.scraper';
import type { ScrapeSummary } from './scrape.service';

export const PLAYER_MOVEMENT_SOURCE_NAME = 'kbo-player-movements';

/**
 * 수집할 KBO 표의 연도. 표는 달력 연도로 나뉘므로 평소에는 올해만 받고, 1월에는 지난해 12월 말 공시를
 * 놓치지 않게 지난해도 받는다.
 */
export function resolveTransactionYears(now: Date): number[] {
  const today = toKst(now).date;
  const year = Number(today.slice(0, 4));
  return today.slice(5, 7) === '01' ? [year - 1, year] : [year];
}

/** 같은 줄이 한 번의 INSERT에 두 번 들어가면 ON CONFLICT가 실패하므로 미리 하나로 줄인다. */
export function dedupeTransactions(
  items: readonly PlayerTransactionData[],
): PlayerTransactionData[] {
  const byKey = new Map<string, PlayerTransactionData>();
  for (const item of items) {
    byKey.set(
      [
        item.announcedOn,
        item.categoryCode,
        item.teamCode,
        item.playerName,
        item.position,
      ].join('|'),
      item,
    );
  }
  return [...byKey.values()];
}

/**
 * 전력 보강 현황 수집 (KAN-113). scrape.service.ts에 소스를 더 붙이지 않고 따로 둔다.
 * 실패하면 저장된 공시는 그대로 두고 수집 기록에만 실패를 남긴다.
 */
@Injectable()
export class PlayerMovementScrapeService {
  private readonly logger = new Logger(PlayerMovementScrapeService.name);

  constructor(
    private readonly scraper: PlayerTransactionScraper,
    private readonly playerMovementsService: PlayerMovementsService,
    private readonly scrapeSourceHealthService: ScrapeSourceHealthService,
  ) {}

  async scrape(now: Date = new Date()): Promise<ScrapeSummary> {
    const startedAt = Date.now();
    try {
      const items = dedupeTransactions(
        await this.scraper.scrape(resolveTransactionYears(now)),
      );
      const savedAt = new Date();
      const savedCount = await this.save(items, savedAt);
      const durationMs = Date.now() - startedAt;
      const failedCount = items.length - savedCount;
      await this.scrapeSourceHealthService.log({
        sourceName: PLAYER_MOVEMENT_SOURCE_NAME,
        targetUrl: PLAYER_TRANSACTION_SOURCE_URL,
        status: ScrapeStatus.SUCCESS,
        httpStatusCode: 200,
        durationMs,
        itemsScraped: savedCount,
        errorMessage:
          failedCount > 0
            ? `${failedCount}/${items.length} transactions failed to save (see server logs)`
            : null,
        scrapedAt: savedAt,
      });
      return { itemsScraped: savedCount, durationMs };
    } catch (error) {
      await this.logFailure(startedAt, error);
      throw error;
    }
  }

  private async save(
    items: PlayerTransactionData[],
    savedAt: Date,
  ): Promise<number> {
    try {
      await this.playerMovementsService.upsertMany(items, savedAt);
      return items.length;
    } catch (error) {
      this.logger.warn(
        `Batch upsert failed for player transactions (${items.length} items), falling back to per-item save: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    let savedCount = 0;
    for (const item of items) {
      try {
        await this.playerMovementsService.upsertMany([item], savedAt);
        savedCount++;
      } catch (itemError) {
        this.logger.warn(
          `Failed to save player transaction ${item.announcedOn} ${item.teamCode} ${item.playerName}: ${itemError instanceof Error ? itemError.message : String(itemError)}`,
        );
      }
    }
    return savedCount;
  }

  private async logFailure(startedAt: number, error: unknown): Promise<void> {
    const errorMessage = error instanceof Error ? error.message : String(error);
    this.logger.error(
      `${PLAYER_MOVEMENT_SOURCE_NAME} scrape failed: ${errorMessage}`,
    );
    try {
      await this.scrapeSourceHealthService.log({
        sourceName: PLAYER_MOVEMENT_SOURCE_NAME,
        targetUrl: PLAYER_TRANSACTION_SOURCE_URL,
        status: ScrapeStatus.FAILURE,
        httpStatusCode: null,
        durationMs: Date.now() - startedAt,
        itemsScraped: null,
        errorMessage,
        scrapedAt: new Date(),
      });
    } catch (logError) {
      this.logger.error(
        `Failed to record scrape failure for ${PLAYER_MOVEMENT_SOURCE_NAME}: ${logError instanceof Error ? logError.message : String(logError)}`,
      );
    }
  }
}
