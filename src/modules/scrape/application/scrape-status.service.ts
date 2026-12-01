import { Injectable, Logger } from '@nestjs/common';
import { toKstGameDay } from '../../../common/kbo/kst';
import { GameService } from '../../game/application/game.service';
import { SeasonService } from '../../game/application/season.service';
import { Game } from '../../game/domain/entities/game.entity';
import { ScrapeSourceHealthService } from '../../scrape-source-health/application/scrape-source-health.service';
import {
  evaluateGameDaySource,
  evaluateManualSource,
  evaluateScheduledSource,
  SCRAPE_SOURCES,
  ScrapeScheduleKind,
  ScrapeSourceStatus,
  SourceRunSummary,
} from './scrape-status';

export interface ScrapeStatusResult {
  checkedAt: Date;
  inSeason: boolean;
  items: ScrapeSourceStatus[];
}

const NO_RUN: SourceRunSummary = {
  lastRunAt: null,
  lastStatus: null,
  lastSuccessAt: null,
  consecutiveFailures: 0,
};

/** 관리자 웹의 "지금 수집 상태"(KAN-94). 예정 회차는 스케줄러와 같은 상수로 계산한다. */
@Injectable()
export class ScrapeStatusService {
  private readonly logger = new Logger(ScrapeStatusService.name);

  constructor(
    private readonly scrapeSourceHealthService: ScrapeSourceHealthService,
    private readonly gameService: GameService,
    private readonly seasonService: SeasonService,
  ) {}

  async getStatus(now: Date = new Date()): Promise<ScrapeStatusResult> {
    const [inSeason, latest, games] = await Promise.all([
      this.isInSeason(now),
      this.scrapeSourceHealthService.findLatestBySource(
        SCRAPE_SOURCES.map((source) => source.sourceName),
      ),
      this.gameService.findAll({ gameDate: toKstGameDay(now), limit: 100 }),
    ]);
    const runBySource = new Map<string, SourceRunSummary>(
      latest.map(({ sourceName, ...run }) => [sourceName, run]),
    );

    const items: ScrapeSourceStatus[] = [];
    for (const source of SCRAPE_SOURCES) {
      const run = runBySource.get(source.sourceName) ?? NO_RUN;
      if (source.kind === ScrapeScheduleKind.MANUAL) {
        items.push(evaluateManualSource(source, run));
      } else if (source.kind === ScrapeScheduleKind.SCHEDULED) {
        items.push(evaluateScheduledSource(source, run, inSeason, now));
      } else {
        const targetStartTimes = games.data
          .filter((game: Game) => game.status === source.targetStatus)
          .map((game) => game.scheduledAt);
        const firstRunAt =
          targetStartTimes.length === 0
            ? null
            : await this.scrapeSourceHealthService.findFirstRunAt(
                source.sourceName,
                new Date(
                  Math.min(...targetStartTimes.map((time) => time.getTime())),
                ),
              );
        items.push(
          evaluateGameDaySource(
            source,
            run,
            { targetStartTimes, firstRunAt },
            now,
          ),
        );
      }
    }
    return { checkedAt: now, inSeason, items };
  }

  /** 스케줄러와 같이, 시즌 판정에 실패하면 시즌 중으로 본다 (수집이 도는 쪽 기준). */
  private async isInSeason(now: Date): Promise<boolean> {
    try {
      return await this.seasonService.isInSeason(now);
    } catch (error) {
      this.logger.error(
        `failed to check season window, assuming in-season: ${error instanceof Error ? error.message : String(error)}`,
      );
      return true;
    }
  }
}
