import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  firstDayOfNextMonth,
  toKst,
  toKstGameDay,
} from '../../../common/kbo/kst';
import { GameService } from '../../game/application/game.service';
import { Game, GameStatus } from '../../game/domain/entities/game.entity';
import { SeasonService } from '../../game/application/season.service';
import {
  DAILY_PREVIEW_HOUR,
  DAILY_ROSTER_HOUR,
  EVENING_HOURS,
  NEXT_SEASON_OPENING_MONTHS,
  OFF_SEASON_HOUR,
  PLAYER_MOVEMENT_HOURS,
  PLAYER_MOVEMENT_MINUTE,
  isEveningHourlySlot,
  isInGameWindow,
} from './scrape-schedule';
import { PlayerMovementScrapeService } from './player-movement-scrape.service';
import { ScrapeService } from './scrape.service';

const EVENING_HOURLY_CRON = `0 ${EVENING_HOURS.join(',')} * * *`;
/**
 * 경기 일정·결과 스크랩은 매시 정각에 깨어나되, 저녁 회차와 경기 시간대에만 실제로 요청한다.
 * 5분 간격이었으나 회차마다 네이버 요청이 나가 1시간 간격으로 줄였다.
 */
const HOURLY_CRON = '0 * * * *';
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * 회차 시각은 `scrape-schedule.ts`의 상수로만 정한다. 관리자 수집 상태(멈춤 판단, KAN-94)가
 * 같은 상수로 예정 회차를 계산하므로, 여기서 시각을 직접 쓰면 오경보가 난다.
 */
const DAILY_ROSTER_CRON = `0 ${DAILY_ROSTER_HOUR} * * *`;
const DAILY_PREVIEW_CRON = `0 ${DAILY_PREVIEW_HOUR} * * *`;
const PLAYER_MOVEMENT_CRON = `${PLAYER_MOVEMENT_MINUTE} ${PLAYER_MOVEMENT_HOURS.join(',')} * * *`;
const KST_CRON_OPTIONS = { timeZone: 'Asia/Seoul' };

interface MonthTarget {
  seasonYear: number;
  month: string;
  /** 비시즌 일정 확인은 경기가 없는 달이 정상이므로 0건을 실패로 남기지 않는다. */
  allowEmpty: boolean;
}

@Injectable()
export class ScrapeScheduler {
  private readonly logger = new Logger(ScrapeScheduler.name);
  /** 한 회차가 길어져도 다음 회차와 겹치지 않도록 진행 중 여부를 기억한다. */
  private gamesScrapeRunning = false;
  private playerMovementsScrapeRunning = false;

  constructor(
    private readonly scrapeService: ScrapeService,
    private readonly gameService: GameService,
    private readonly seasonService: SeasonService,
    private readonly playerMovementScrapeService: PlayerMovementScrapeService,
  ) {}

  /**
   * 시즌 중에는 매시 정각(17시~다음날 1시)에 이번 달을, 경기 시간대에는 그 경기가 속한 달을 스크랩한다.
   * 자정을 넘겨 끝나는 월말 경기는 다음 달 목록에 없으므로 경기가 속한 달을 따로 요청해야 한다.
   * 비시즌에는 하루 한 번 이번 달과 다음 달, 다음 시즌의 3·4월을 받아, KBO가 다음 시즌 일정을 발표하면
   * 그날 DB에 들어오게 한다(앱 비시즌 홈의 개막 카운트다운, KAN-113). 현재 시즌(SeasonService)이
   * 이 개막 일정으로 넘어가므로 이 확인을 빼면 시즌이 바뀌지 않는다.
   */
  @Cron(HOURLY_CRON, KST_CRON_OPTIONS)
  async scrapeGames(): Promise<void> {
    if (this.gamesScrapeRunning) {
      this.logger.warn(
        'previous games scrape is still running, skipping this run',
      );
      return;
    }
    this.gamesScrapeRunning = true;
    try {
      const now = new Date();
      const months = new Map<string, MonthTarget>();
      if (isEveningHourlySlot(now)) {
        const today = toKst(now).date;
        if (await this.isInSeason(now)) {
          addMonth(months, today, false);
        } else if (toKst(now).hour === OFF_SEASON_HOUR) {
          addMonth(months, today, true);
          addMonth(months, firstDayOfNextMonth(today), true);
          const nextSeason =
            (await this.seasonService.getCurrentSeasonYear(now)) + 1;
          for (const month of NEXT_SEASON_OPENING_MONTHS) {
            addMonth(months, `${nextSeason}-${month}-01`, true);
          }
        }
      }
      for (const game of await this.findGamesInWindow(now)) {
        addMonth(months, game.gameDate, false);
      }

      for (const { seasonYear, month, allowEmpty } of months.values()) {
        try {
          await this.scrapeService.scrapeGames(seasonYear, month, {
            allowEmpty,
          });
        } catch (error) {
          this.logger.error(
            `scheduled games scrape failed for ${seasonYear}-${month}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    } catch (error) {
      this.logger.error(
        `scheduled games scrape failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.gamesScrapeRunning = false;
    }
  }

  /** 시즌 판정에 실패하면 평소(시즌 중)처럼 돌려 수집이 멈추지 않게 한다. */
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

  /** 시즌 중이면 매 저녁 회차, 비시즌이면 하루 한 번(OFF_SEASON_HOUR)만 돈다. */
  private async shouldRunEveningScrape(now: Date): Promise<boolean> {
    if (toKst(now).hour === OFF_SEASON_HOUR) return true;
    return this.isInSeason(now);
  }

  /** 자정을 넘겨 진행 중인 경기도 잡도록 오늘과 어제(KST) 경기를 함께 본다. */
  private async findGamesInWindow(now: Date): Promise<Game[]> {
    const gameDates = [
      toKst(now).date,
      toKst(new Date(now.getTime() - DAY_MS)).date,
    ];
    const games: Game[] = [];
    for (const gameDate of gameDates) {
      const { data } = await this.gameService.findAll({ gameDate, limit: 100 });
      games.push(...data.filter((game) => isInGameWindow(game, now)));
    }
    return games;
  }

  @Cron(DAILY_PREVIEW_CRON, KST_CRON_OPTIONS)
  async scrapeGamePreviews(): Promise<void> {
    const gameDate = toKstGameDay(new Date());
    try {
      await this.scrapeService.scrapeGamePreviews(gameDate);
    } catch (error) {
      this.logger.error(
        `scheduled game-preview scrape failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  @Cron(PLAYER_MOVEMENT_CRON, KST_CRON_OPTIONS)
  async scrapePlayerMovements(): Promise<void> {
    if (this.playerMovementsScrapeRunning) {
      this.logger.warn(
        'previous player-movements scrape still running, skipping this run',
      );
      return;
    }
    this.playerMovementsScrapeRunning = true;
    try {
      await this.playerMovementScrapeService.scrape();
    } catch (error) {
      this.logger.error(
        `scheduled player-movements scrape failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.playerMovementsScrapeRunning = false;
    }
  }

  @Cron(DAILY_ROSTER_CRON, KST_CRON_OPTIONS)
  async scrapeRoster(): Promise<void> {
    try {
      await this.scrapeService.scrapeRoster();
    } catch (error) {
      this.logger.error(
        `scheduled roster scrape failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  @Cron(EVENING_HOURLY_CRON, KST_CRON_OPTIONS)
  async scrapeStandings(): Promise<void> {
    try {
      const now = new Date();
      if (!(await this.shouldRunEveningScrape(now))) return;
      await this.scrapeService.scrapeStandings(
        await this.seasonService.getCurrentSeasonYear(now),
      );
    } catch (error) {
      this.logger.error(
        `scheduled standings scrape failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  @Cron(EVENING_HOURLY_CRON, KST_CRON_OPTIONS)
  async scrapeSeasonStats(): Promise<void> {
    try {
      const now = new Date();
      if (!(await this.shouldRunEveningScrape(now))) return;
      await this.scrapeService.scrapeSeasonStats(
        await this.seasonService.getCurrentSeasonYear(now),
      );
    } catch (error) {
      this.logger.error(
        `scheduled season-stats scrape failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * 진행 중인 경기만 대상으로 한다. 종료된 경기의 박스스코어는 문자중계 회차(`scrapePlayByPlay`)가
   * 이벤트·점수표와 함께 순서대로 저장한다 (점수표를 투수 기록보다 먼저 저장하지 않기 위해).
   */
  @Cron(EVENING_HOURLY_CRON, KST_CRON_OPTIONS)
  async scrapeGameStats(): Promise<void> {
    const gameDate = toKstGameDay(new Date());
    let todaysGames: Game[];
    try {
      todaysGames = (await this.gameService.findAll({ gameDate, limit: 100 }))
        .data;
    } catch (error) {
      this.logger.error(
        `scheduled game-stats scrape failed to load games for ${gameDate}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }

    const targets = todaysGames.filter(
      (game) => game.status === GameStatus.IN_PROGRESS,
    );

    for (const game of targets) {
      try {
        await this.scrapeService.scrapeGameStats(game.id);
      } catch (error) {
        this.logger.error(
          `scheduled game-stats scrape failed for ${game.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  /**
   * 진행 중인 경기는 이닝 전체를 매시간 다시 받아야 해 비효율적이고, 타자-투수 상대전적과
   * 경기 요약은 완료된 경기만으로도 목적을 달성하므로 FINISHED 상태만 대상으로 한다.
   * 경기마다 박스스코어 → 타석·이벤트 → 점수표 순으로 저장한다.
   */
  @Cron(EVENING_HOURLY_CRON, KST_CRON_OPTIONS)
  async scrapePlayByPlay(): Promise<void> {
    const gameDate = toKstGameDay(new Date());
    let todaysGames: Game[];
    try {
      todaysGames = (await this.gameService.findAll({ gameDate, limit: 100 }))
        .data;
    } catch (error) {
      this.logger.error(
        `scheduled play-by-play scrape failed to load games for ${gameDate}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }

    const targets = todaysGames.filter(
      (game) => game.status === GameStatus.FINISHED,
    );

    for (const game of targets) {
      try {
        await this.scrapeService.scrapePlayByPlay(game.id);
      } catch (error) {
        this.logger.error(
          `scheduled play-by-play scrape failed for ${game.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
}

/**
 * "YYYY-MM-DD"가 속한 달을 중복 없이 모은다 (같은 달은 한 번만 스크랩).
 * 같은 달이 경기 시간대로도 잡히면 0건을 실패로 남기도록 allowEmpty를 끈다.
 */
function addMonth(
  months: Map<string, MonthTarget>,
  date: string,
  allowEmpty: boolean,
): void {
  const [year, month] = date.split('-');
  const key = `${year}-${month}`;
  months.set(key, {
    seasonYear: Number(year),
    month,
    allowEmpty: allowEmpty && (months.get(key)?.allowEmpty ?? true),
  });
}
