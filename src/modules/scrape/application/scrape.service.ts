import { Injectable, Logger } from '@nestjs/common';
import { resolveKboTeamByCode, KBO_TEAMS } from '../../../common/kbo/kbo-team';
import { toKst, toKstGameDay } from '../../../common/kbo/kst';
import { GameService } from '../../game/application/game.service';
import {
  Game,
  GameSeries,
  GameStatus,
} from '../../game/domain/entities/game.entity';
import { GameEventService } from '../../game-events/application/game-event.service';
import { GameEvent } from '../../game-events/domain/entities/game-event.entity';
import { GameLineScoreService } from '../../game-line-scores/application/game-line-score.service';
import { GameLineScore } from '../../game-line-scores/domain/entities/game-line-score.entity';
import { GamePreviewService } from '../../game-preview/application/game-preview.service';
import { GamePreview } from '../../game-preview/domain/entities/game-preview.entity';
import { GameStatService } from '../../game-stats/application/game-stat.service';
import { GameStat } from '../../game-stats/domain/entities/game-stat.entity';
import { PlateAppearanceService } from '../../plate-appearances/application/plate-appearance.service';
import { PlateAppearance } from '../../plate-appearances/domain/entities/plate-appearance.entity';
import { PlayerService } from '../../players/application/player.service';
import { Player } from '../../players/domain/entities/player.entity';
import { ScrapeSourceHealthService } from '../../scrape-source-health/application/scrape-source-health.service';
import { ScrapeStatus } from '../../scrape-source-health/domain/entities/scrape-source-health.entity';
import { SeasonBattingStatService } from '../../season-stats/application/season-batting-stat.service';
import { SeasonPitchingStatService } from '../../season-stats/application/season-pitching-stat.service';
import { SeasonBattingStat } from '../../season-stats/domain/entities/season-batting-stat.entity';
import { SeasonPitchingStat } from '../../season-stats/domain/entities/season-pitching-stat.entity';
import { StandingService } from '../../standings/application/standing.service';
import { Standing } from '../../standings/domain/entities/standing.entity';
import {
  GAME_CENTER_SOURCE_URL,
  GamePreviewScraper,
} from '../infrastructure/scrapers/game-preview.scraper';
import {
  NAVER_GAME_RECORD_URL,
  GameStatsScraper,
  ScrapedGameRecord,
  ScrapedGameStat,
} from '../infrastructure/scrapers/game-stats.scraper';
import {
  GameScraper,
  SCHEDULE_SOURCE_URL,
} from '../infrastructure/scrapers/game.scraper';
import { toNaverGameId } from '../infrastructure/scrapers/naver-game-id';
import {
  NAVER_RELAY_URL,
  PlayByPlayScraper,
  RosterEntry,
} from '../infrastructure/scrapers/play-by-play.scraper';
import {
  ROSTER_SOURCE_URL,
  RosterScraper,
} from '../infrastructure/scrapers/roster.scraper';
import {
  SEASON_HITTER_DETAIL_SOURCE_URL,
  SEASON_HITTER_SOURCE_URL,
  SEASON_PITCHER_SOURCE_URL,
  SEASON_RUNNER_SOURCE_URL,
  SeasonStatsScraper,
} from '../infrastructure/scrapers/season-stats.scraper';
import {
  STANDINGS_SOURCE_URL,
  StandingsScraper,
} from '../infrastructure/scrapers/standings.scraper';
import {
  isBattingQualified,
  isPitchingQualified,
  planQualification,
} from './season-qualification';

export interface ScrapeSummary {
  itemsScraped: number;
  durationMs: number;
}

/** 시즌 전체 백필은 수백 경기를 순회하므로 roster 스크랩(팀 10개, 500ms)보다 넉넉한 텀을 둔다. */
const BACKFILL_DELAY_MS = 2000;
/** 같은 경기의 박스스코어와 문자중계를 잇달아 요청할 때의 텀 (문자중계 이닝 간 텀과 같다). */
const SAME_GAME_REQUEST_DELAY_MS = 300;

@Injectable()
export class ScrapeService {
  private readonly logger = new Logger(ScrapeService.name);

  constructor(
    private readonly gameScraper: GameScraper,
    private readonly gamePreviewScraper: GamePreviewScraper,
    private readonly standingsScraper: StandingsScraper,
    private readonly gameStatsScraper: GameStatsScraper,
    private readonly playByPlayScraper: PlayByPlayScraper,
    private readonly rosterScraper: RosterScraper,
    private readonly seasonStatsScraper: SeasonStatsScraper,
    private readonly gameService: GameService,
    private readonly gamePreviewService: GamePreviewService,
    private readonly standingService: StandingService,
    private readonly gameStatService: GameStatService,
    private readonly plateAppearanceService: PlateAppearanceService,
    private readonly gameEventService: GameEventService,
    private readonly gameLineScoreService: GameLineScoreService,
    private readonly playerService: PlayerService,
    private readonly seasonBattingStatService: SeasonBattingStatService,
    private readonly seasonPitchingStatService: SeasonPitchingStatService,
    private readonly scrapeSourceHealthService: ScrapeSourceHealthService,
  ) {}

  async scrapeGames(
    seasonYear: number,
    gameMonth?: string,
    options: { allowEmpty?: boolean } = {},
  ): Promise<ScrapeSummary> {
    const sourceName = 'kbo-schedule';
    const startedAt = Date.now();

    try {
      const scraped = await this.gameScraper.scrape(seasonYear, gameMonth);
      if (scraped.length === 0) {
        if (!options.allowEmpty) {
          throw new Error('No games scraped from source');
        }
        // 비시즌 일정 확인: 요청은 성공했고 경기가 없을 뿐이라 0건 성공으로 남긴다.
        const durationMs = Date.now() - startedAt;
        await this.scrapeSourceHealthService.log({
          sourceName,
          targetUrl: SCHEDULE_SOURCE_URL,
          status: ScrapeStatus.SUCCESS,
          httpStatusCode: 200,
          durationMs,
          itemsScraped: 0,
          errorMessage: null,
          scrapedAt: new Date(),
        });
        return { itemsScraped: 0, durationMs };
      }
      const now = new Date();

      const games = scraped.map(
        (item) =>
          new Game({
            id: item.id,
            seasonYear,
            gameDate: item.gameDate,
            scheduledAt: item.scheduledAt,
            stadium: item.stadium,
            homeTeamCode: item.homeTeamCode,
            homeTeamName: item.homeTeamName,
            awayTeamCode: item.awayTeamCode,
            awayTeamName: item.awayTeamName,
            homeScore: item.homeScore,
            awayScore: item.awayScore,
            homeStarterPitcher: item.homeStarterPitcher,
            awayStarterPitcher: item.awayStarterPitcher,
            currentInning: null,
            status: item.status,
            series: item.series,
            seriesGameNumber: item.seriesGameNumber,
            sourceUrl: item.sourceUrl,
            createdAt: now,
            updatedAt: now,
          }),
      );
      let savedCount = 0;
      try {
        await this.gameService.upsertMany(games);
        savedCount = games.length;
      } catch (error) {
        this.logger.warn(
          `Batch upsert failed for games (${games.length} items), falling back to per-item save: ${error instanceof Error ? error.message : String(error)}`,
        );
        for (const game of games) {
          try {
            await this.gameService.upsert(game);
            savedCount++;
          } catch (itemError) {
            this.logger.warn(
              `Failed to save game ${game.id}: ${itemError instanceof Error ? itemError.message : String(itemError)}`,
            );
          }
        }
      }

      await this.cancelDroppedPostseasonGames(seasonYear, games, now);

      const durationMs = Date.now() - startedAt;
      const failedCount = scraped.length - savedCount;
      await this.scrapeSourceHealthService.log({
        sourceName,
        targetUrl: SCHEDULE_SOURCE_URL,
        status: ScrapeStatus.SUCCESS,
        httpStatusCode: 200,
        durationMs,
        itemsScraped: savedCount,
        errorMessage:
          failedCount > 0
            ? `${failedCount}/${scraped.length} games failed to save (see server logs)`
            : null,
        scrapedAt: now,
      });
      return { itemsScraped: savedCount, durationMs };
    } catch (error) {
      await this.logFailure(sourceName, SCHEDULE_SOURCE_URL, startedAt, error);
      throw error;
    }
  }

  /**
   * 시리즈가 일찍 끝나면 KBO 일정은 열리지 않은 남은 경기(예: 5차전에서 끝난 한국시리즈의
   * 6·7차전)를 목록에서 뺀다. upsert만으로는 이미 저장된 그 경기가 예정 상태로 남으므로,
   * 이번에 받은 달의 포스트시즌 경기 중 날짜가 지났는데 예정 상태이고 목록에 없는 경기를 취소로
   * 바꾼다. 포스트시즌 경기를 하나도 받지 못한 달은 목록이 비정상일 수 있어 건드리지 않는다.
   * 실패해도 일정 저장 결과에는 영향을 주지 않는다.
   */
  private async cancelDroppedPostseasonGames(
    seasonYear: number,
    scrapedGames: Game[],
    now: Date,
  ): Promise<void> {
    const postseason = scrapedGames.filter(
      (game) => game.series !== GameSeries.REGULAR,
    );
    const months = new Set(postseason.map((game) => game.gameDate.slice(0, 7)));
    if (months.size === 0) return;
    const scrapedIds = new Set(scrapedGames.map((game) => game.id));
    const todayKst = toKst(now).date;

    try {
      const { data: scheduled } = await this.gameService.findAll({
        seasonYear,
        status: GameStatus.SCHEDULED,
        limit: 1000,
      });
      const dropped = scheduled.filter(
        (game) =>
          game.series !== GameSeries.REGULAR &&
          months.has(game.gameDate.slice(0, 7)) &&
          game.gameDate < todayKst &&
          !scrapedIds.has(game.id),
      );
      for (const game of dropped) {
        await this.gameService.upsert(
          new Game({ ...game, status: GameStatus.CANCELLED, updatedAt: now }),
        );
        this.logger.log(
          `Marked unplayed postseason game ${game.id} (${game.gameDate}) as CANCELLED`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Failed to cancel unplayed postseason games: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * 경기 시작 전(GAME_STATE_SC=1)인 오늘 경기의 프리뷰(팀 전력비교/선발투수 매치업)를
   * 스크랩한다. 이미 시작했거나 대상 경기가 없는 날은 정상적인 상태이므로(예: 크론이
   * 이미 경기가 다 시작된 이후에 실행됨) 0건을 실패로 취급하지 않는다.
   */
  async scrapeGamePreviews(gameDate?: string): Promise<ScrapeSummary> {
    const sourceName = 'kbo-game-preview';
    const startedAt = Date.now();
    const date = gameDate ?? toKstGameDay(new Date());

    try {
      const scraped = await this.gamePreviewScraper.scrape(date);
      const now = new Date();

      const previews = scraped.map(
        (item) =>
          new GamePreview({
            gameId: item.gameId,
            awayTeamRecord: item.awayTeam.record,
            awayRecentForm: item.awayTeam.recentForm,
            awayTeamEra: item.awayTeam.era,
            awayTeamBattingAverage: item.awayTeam.battingAverage,
            awayTeamAvgRunsScored: item.awayTeam.avgRunsScored,
            awayTeamAvgRunsAllowed: item.awayTeam.avgRunsAllowed,
            homeTeamRecord: item.homeTeam.record,
            homeRecentForm: item.homeTeam.recentForm,
            homeTeamEra: item.homeTeam.era,
            homeTeamBattingAverage: item.homeTeam.battingAverage,
            homeTeamAvgRunsScored: item.homeTeam.avgRunsScored,
            homeTeamAvgRunsAllowed: item.homeTeam.avgRunsAllowed,
            awayPitcherName: item.awayPitcher?.name ?? null,
            awayPitcherStyle: item.awayPitcher?.style ?? null,
            awayPitcherSeasonRecord: item.awayPitcher?.seasonRecord ?? null,
            awayPitcherHeadToHeadRecord:
              item.awayPitcher?.headToHeadRecord ?? null,
            awayPitcherEra: item.awayPitcher?.era ?? null,
            awayPitcherWar: item.awayPitcher?.war ?? null,
            awayPitcherGames: item.awayPitcher?.games ?? null,
            awayPitcherAvgInnings: item.awayPitcher?.avgInnings ?? null,
            awayPitcherQualityStarts: item.awayPitcher?.qualityStarts ?? null,
            awayPitcherWhip: item.awayPitcher?.whip ?? null,
            homePitcherName: item.homePitcher?.name ?? null,
            homePitcherStyle: item.homePitcher?.style ?? null,
            homePitcherSeasonRecord: item.homePitcher?.seasonRecord ?? null,
            homePitcherHeadToHeadRecord:
              item.homePitcher?.headToHeadRecord ?? null,
            homePitcherEra: item.homePitcher?.era ?? null,
            homePitcherWar: item.homePitcher?.war ?? null,
            homePitcherGames: item.homePitcher?.games ?? null,
            homePitcherAvgInnings: item.homePitcher?.avgInnings ?? null,
            homePitcherQualityStarts: item.homePitcher?.qualityStarts ?? null,
            homePitcherWhip: item.homePitcher?.whip ?? null,
            scrapedAt: now,
            createdAt: now,
            updatedAt: now,
          }),
      );

      let savedCount = 0;
      try {
        await this.gamePreviewService.upsertMany(previews);
        savedCount = previews.length;
      } catch (error) {
        this.logger.warn(
          `Batch upsert failed for game previews (${previews.length} items), falling back to per-item save: ${error instanceof Error ? error.message : String(error)}`,
        );
        for (const preview of previews) {
          try {
            await this.gamePreviewService.upsert(preview);
            savedCount++;
          } catch (itemError) {
            this.logger.warn(
              `Failed to save game preview for ${preview.gameId}: ${itemError instanceof Error ? itemError.message : String(itemError)}`,
            );
          }
        }
      }

      const durationMs = Date.now() - startedAt;
      const failedCount = previews.length - savedCount;
      await this.scrapeSourceHealthService.log({
        sourceName,
        targetUrl: GAME_CENTER_SOURCE_URL,
        status: ScrapeStatus.SUCCESS,
        httpStatusCode: 200,
        durationMs,
        itemsScraped: savedCount,
        errorMessage:
          failedCount > 0
            ? `${failedCount}/${previews.length} game previews failed to save (see server logs)`
            : null,
        scrapedAt: now,
      });
      return { itemsScraped: savedCount, durationMs };
    } catch (error) {
      await this.logFailure(
        sourceName,
        GAME_CENTER_SOURCE_URL,
        startedAt,
        error,
      );
      throw error;
    }
  }

  async scrapeStandings(seasonYear: number): Promise<ScrapeSummary> {
    const sourceName = 'kbo-team-rank';
    const startedAt = Date.now();

    try {
      const scraped = await this.standingsScraper.scrape(seasonYear);
      if (scraped.length === 0) {
        throw new Error('No standings scraped from source');
      }
      const now = new Date();

      const [teamBatting, teamPitching, teamRuns] = await Promise.all([
        this.gameStatService.aggregateTeamBatting(seasonYear),
        this.gameStatService.aggregateTeamPitching(seasonYear),
        this.gameService.aggregateTeamRuns(seasonYear),
      ]);
      const battingByTeam = new Map(
        teamBatting.map((row) => [row.teamCode, row]),
      );
      const pitchingByTeam = new Map(
        teamPitching.map((row) => [row.teamCode, row]),
      );
      const runsByTeam = new Map(teamRuns.map((row) => [row.teamCode, row]));

      const standings = scraped.map(
        (item) =>
          new Standing({
            id: 0,
            seasonYear,
            teamCode: item.teamCode,
            teamName: item.teamName,
            rank: item.rank,
            gamesPlayed: item.gamesPlayed,
            wins: item.wins,
            losses: item.losses,
            draws: item.draws,
            winRate: item.winRate,
            gamesBehind: item.gamesBehind,
            streak: item.streak,
            last10: item.last10,
            homeRecord: item.homeRecord,
            awayRecord: item.awayRecord,
            battingAverage:
              battingByTeam.get(item.teamCode)?.battingAverage ?? '0.000',
            era: pitchingByTeam.get(item.teamCode)?.era ?? '0.00',
            runsScored: runsByTeam.get(item.teamCode)?.runsScored ?? 0,
            runsAllowed: runsByTeam.get(item.teamCode)?.runsAllowed ?? 0,
            calculatedAt: now,
            createdAt: now,
            updatedAt: now,
          }),
      );
      let savedCount = 0;
      try {
        await this.standingService.upsertMany(standings);
        savedCount = standings.length;
      } catch (error) {
        this.logger.warn(
          `Batch upsert failed for standings (${standings.length} items), falling back to per-item save: ${error instanceof Error ? error.message : String(error)}`,
        );
        for (const standing of standings) {
          try {
            await this.standingService.upsert(standing);
            savedCount++;
          } catch (itemError) {
            this.logger.warn(
              `Failed to save standing for team ${standing.teamCode}: ${itemError instanceof Error ? itemError.message : String(itemError)}`,
            );
          }
        }
      }

      const durationMs = Date.now() - startedAt;
      const failedCount = standings.length - savedCount;
      await this.scrapeSourceHealthService.log({
        sourceName,
        targetUrl: STANDINGS_SOURCE_URL,
        status: ScrapeStatus.SUCCESS,
        httpStatusCode: 200,
        durationMs,
        itemsScraped: savedCount,
        errorMessage:
          failedCount > 0
            ? `${failedCount}/${standings.length} standings failed to save (see server logs)`
            : null,
        scrapedAt: now,
      });
      return { itemsScraped: savedCount, durationMs };
    } catch (error) {
      await this.logFailure(sourceName, STANDINGS_SOURCE_URL, startedAt, error);
      throw error;
    }
  }

  /** `requestDelayMs`는 수동 수집에서 KBO 요청 사이 쉬는 시간을 늘릴 때만 넘긴다. */
  async scrapeSeasonStats(
    seasonYear: number,
    requestDelayMs?: number,
  ): Promise<ScrapeSummary> {
    const sourceName = 'kbo-season-stats';
    const targetUrl = [
      SEASON_HITTER_SOURCE_URL,
      SEASON_HITTER_DETAIL_SOURCE_URL,
      SEASON_RUNNER_SOURCE_URL,
      SEASON_PITCHER_SOURCE_URL,
    ].join(', ');
    const startedAt = Date.now();

    try {
      // 같은 사이트에 요청을 겹쳐 보내지 않도록 타자와 투수를 차례로 받는다.
      const scrapedBatting = await this.seasonStatsScraper.scrapeBatting(
        seasonYear,
        requestDelayMs,
      );
      const scrapedPitching = await this.seasonStatsScraper.scrapePitching(
        seasonYear,
        requestDelayMs,
      );
      if (scrapedBatting.length === 0 && scrapedPitching.length === 0) {
        throw new Error('No season stats scraped from source');
      }
      const now = new Date();
      const [teamGames, existingBatting, existingPitching] = await Promise.all([
        this.loadTeamGames(seasonYear),
        this.seasonBattingStatService.findBySeasonYear({ seasonYear }),
        this.seasonPitchingStatService.findBySeasonYear({ seasonYear }),
      ]);
      const battingPlan = planQualification(
        scrapedBatting,
        existingBatting,
        teamGames,
        (row, games) => isBattingQualified(row.plateAppearances, games),
      );
      const pitchingPlan = planQualification(
        scrapedPitching,
        existingPitching,
        teamGames,
        (row, games) => isPitchingQualified(row.inningsPitched, games),
      );

      const battingStats = scrapedBatting.map(
        (item, index) =>
          new SeasonBattingStat({
            id: 0,
            seasonYear,
            teamCode: item.teamCode,
            teamName: item.teamName,
            playerName: item.playerName,
            rank: item.rank,
            qualified: battingPlan.scrapedFlags[index],
            battingAverage: item.battingAverage,
            games: item.games,
            plateAppearances: item.plateAppearances,
            atBats: item.atBats,
            runs: item.runs,
            hits: item.hits,
            doubles: item.doubles,
            triples: item.triples,
            homeRuns: item.homeRuns,
            totalBases: item.totalBases,
            rbi: item.rbi,
            sacrificeHits: item.sacrificeHits,
            sacrificeFlies: item.sacrificeFlies,
            walks: item.walks,
            intentionalWalks: item.intentionalWalks,
            hitByPitch: item.hitByPitch,
            strikeouts: item.strikeouts,
            groundedIntoDoublePlays: item.groundedIntoDoublePlays,
            sluggingPct: item.sluggingPct,
            onBasePct: item.onBasePct,
            ops: item.ops,
            scoringPositionAvg: item.scoringPositionAvg,
            stolenBases: item.stolenBases,
            caughtStealing: item.caughtStealing,
            createdAt: now,
            updatedAt: now,
          }),
      );
      const pitchingStats = scrapedPitching.map(
        (item, index) =>
          new SeasonPitchingStat({
            id: 0,
            seasonYear,
            teamCode: item.teamCode,
            teamName: item.teamName,
            playerName: item.playerName,
            rank: item.rank,
            qualified: pitchingPlan.scrapedFlags[index],
            era: item.era,
            games: item.games,
            wins: item.wins,
            losses: item.losses,
            saves: item.saves,
            holds: item.holds,
            winPct: item.winPct,
            inningsPitched: item.inningsPitched,
            hitsAllowed: item.hitsAllowed,
            homeRunsAllowed: item.homeRunsAllowed,
            walksAllowed: item.walksAllowed,
            hitByPitch: item.hitByPitch,
            strikeoutsPitched: item.strikeoutsPitched,
            runsAllowed: item.runsAllowed,
            earnedRuns: item.earnedRuns,
            whip: item.whip,
            createdAt: now,
            updatedAt: now,
          }),
      );

      let savedCount = 0;
      try {
        await this.seasonBattingStatService.upsertMany(battingStats);
        savedCount += battingStats.length;
      } catch (error) {
        this.logger.warn(
          `Batch upsert failed for season batting stats (${battingStats.length} items), falling back to per-item save: ${error instanceof Error ? error.message : String(error)}`,
        );
        for (const stat of battingStats) {
          try {
            await this.seasonBattingStatService.upsert(stat);
            savedCount++;
          } catch (itemError) {
            this.logger.warn(
              `Failed to save season batting stat for ${stat.playerName} (team ${stat.teamCode}): ${itemError instanceof Error ? itemError.message : String(itemError)}`,
            );
          }
        }
      }
      try {
        await this.seasonPitchingStatService.upsertMany(pitchingStats);
        savedCount += pitchingStats.length;
      } catch (error) {
        this.logger.warn(
          `Batch upsert failed for season pitching stats (${pitchingStats.length} items), falling back to per-item save: ${error instanceof Error ? error.message : String(error)}`,
        );
        for (const stat of pitchingStats) {
          try {
            await this.seasonPitchingStatService.upsert(stat);
            savedCount++;
          } catch (itemError) {
            this.logger.warn(
              `Failed to save season pitching stat for ${stat.playerName} (team ${stat.teamCode}): ${itemError instanceof Error ? itemError.message : String(itemError)}`,
            );
          }
        }
      }

      await this.seasonBattingStatService.setQualified(
        battingPlan.qualifyIds,
        true,
      );
      await this.seasonBattingStatService.setQualified(
        battingPlan.unqualifyIds,
        false,
      );
      await this.seasonPitchingStatService.setQualified(
        pitchingPlan.qualifyIds,
        true,
      );
      await this.seasonPitchingStatService.setQualified(
        pitchingPlan.unqualifyIds,
        false,
      );

      const durationMs = Date.now() - startedAt;
      const totalScraped = scrapedBatting.length + scrapedPitching.length;
      const failedCount = totalScraped - savedCount;
      const warnings: string[] = [];
      if (failedCount > 0) {
        warnings.push(
          `${failedCount}/${totalScraped} season stats failed to save (see server logs)`,
        );
      }
      if (battingPlan.anomaly) {
        warnings.push('0 qualified batters; kept previous qualified flags');
      }
      if (pitchingPlan.anomaly) {
        warnings.push('0 qualified pitchers; kept previous qualified flags');
      }
      if (warnings.length > 0) {
        this.logger.warn(`Season stats ${seasonYear}: ${warnings.join('; ')}`);
      }
      await this.scrapeSourceHealthService.log({
        sourceName,
        targetUrl,
        status: ScrapeStatus.SUCCESS,
        httpStatusCode: 200,
        durationMs,
        itemsScraped: savedCount,
        errorMessage: warnings.length > 0 ? warnings.join('; ') : null,
        scrapedAt: now,
      });
      return { itemsScraped: savedCount, durationMs };
    } catch (error) {
      await this.logFailure(sourceName, targetUrl, startedAt, error);
      throw error;
    }
  }

  /** 규정타석·이닝 판정에 쓰는 팀별 경기 수. 순위가 아직 없으면 빈 Map. */
  private async loadTeamGames(
    seasonYear: number,
  ): Promise<Map<string, number>> {
    const { data } = await this.standingService.findBySeasonYear({
      seasonYear,
      limit: KBO_TEAMS.length,
    });
    return new Map(
      data.map((standing) => [standing.teamCode, standing.gamesPlayed]),
    );
  }

  async scrapeGameStats(gameId: string): Promise<ScrapeSummary> {
    const sourceName = 'naver-box-score';
    const startedAt = Date.now();
    let targetUrl = NAVER_GAME_RECORD_URL;

    try {
      const game = await this.gameService.findById(gameId);
      targetUrl = `${NAVER_GAME_RECORD_URL}/${toNaverGameId(game.id, game.series)}/record`;
      const { scraped, saved } = await this.scrapeAndSaveGameStats(game);
      if (scraped === 0) {
        throw new Error('No game stats scraped from source');
      }

      const durationMs = Date.now() - startedAt;
      const failedCount = scraped - saved;
      await this.scrapeSourceHealthService.log({
        sourceName,
        targetUrl,
        status: ScrapeStatus.SUCCESS,
        httpStatusCode: 200,
        durationMs,
        itemsScraped: saved,
        errorMessage:
          failedCount > 0
            ? `${failedCount}/${scraped} game stats failed to save (see server logs)`
            : null,
        scrapedAt: new Date(),
      });
      return { itemsScraped: saved, durationMs };
    } catch (error) {
      await this.logFailure(sourceName, targetUrl, startedAt, error);
      throw error;
    }
  }

  /**
   * 시즌 전체 FINISHED 경기의 박스스코어를 재스크랩(upsert)한다. game_stats는 원래
   * 당일 경기만 스크랩하는 크론(scrapeGameStats)으로 채워져 시즌 전체를 커버하지 못하고,
   * player_id/at_bats_against 컬럼 추가 이전에 쌓인 행도 해당 값이 비어 있어 이미 있는
   * 경기도 다시 스크랩해 보강한다. 시즌 전체(수백 경기)를 순회하고 경기당
   * BACKFILL_DELAY_MS 만큼 텀을 둬 네이버 API에 부담을 주지 않으므로 수십 분 정도
   * 걸릴 수 있는 일회성/수동 트리거 작업이라 스케줄러에는 등록하지 않는다.
   */
  async scrapeGameStatsBackfill(seasonYear: number): Promise<ScrapeSummary> {
    const sourceName = 'naver-box-score-backfill';
    const startedAt = Date.now();

    try {
      const { data: finishedGames } = await this.gameService.findAll({
        seasonYear,
        status: GameStatus.FINISHED,
        limit: 1000,
      });
      if (finishedGames.length === 0) {
        throw new Error(`No FINISHED games found for season ${seasonYear}`);
      }

      let savedCount = 0;
      let failedGameCount = 0;

      for (const [index, game] of finishedGames.entries()) {
        if (index > 0) {
          await delay(BACKFILL_DELAY_MS);
        }
        try {
          const { saved } = await this.scrapeAndSaveGameStats(game);
          savedCount += saved;
        } catch (error) {
          failedGameCount++;
          this.logger.warn(
            `Failed to backfill game stats for ${game.id}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }

      const durationMs = Date.now() - startedAt;
      await this.scrapeSourceHealthService.log({
        sourceName,
        targetUrl: NAVER_GAME_RECORD_URL,
        status: ScrapeStatus.SUCCESS,
        httpStatusCode: 200,
        durationMs,
        itemsScraped: savedCount,
        errorMessage:
          failedGameCount > 0
            ? `${failedGameCount}/${finishedGames.length} games failed to backfill (see server logs)`
            : null,
        scrapedAt: new Date(),
      });
      return { itemsScraped: savedCount, durationMs };
    } catch (error) {
      await this.logFailure(
        sourceName,
        NAVER_GAME_RECORD_URL,
        startedAt,
        error,
      );
      throw error;
    }
  }

  async scrapePlayByPlay(gameId: string): Promise<ScrapeSummary> {
    const sourceName = 'naver-play-by-play';
    const startedAt = Date.now();
    let targetUrl = NAVER_RELAY_URL;

    try {
      const game = await this.gameService.findById(gameId);
      targetUrl = `${NAVER_RELAY_URL}/${toNaverGameId(game.id, game.series)}/relay`;
      const { scraped, saved } = await this.scrapeAndSavePlayByPlay(game);
      if (scraped === 0) {
        throw new Error('No plate appearances scraped from source');
      }

      const durationMs = Date.now() - startedAt;
      const failedCount = scraped - saved;
      await this.scrapeSourceHealthService.log({
        sourceName,
        targetUrl,
        status: ScrapeStatus.SUCCESS,
        httpStatusCode: 200,
        durationMs,
        itemsScraped: saved,
        errorMessage:
          failedCount > 0
            ? `${failedCount}/${scraped} plate appearances failed to save (see server logs)`
            : null,
        scrapedAt: new Date(),
      });
      return { itemsScraped: saved, durationMs };
    } catch (error) {
      await this.logFailure(sourceName, targetUrl, startedAt, error);
      throw error;
    }
  }

  /**
   * 시즌 전체 FINISHED 경기의 타석 데이터를 스크랩한다. 경기마다 박스스코어·이벤트·점수표도
   * 함께 저장하므로(`scrapeAndSavePlayByPlay`) 경기 요약 백필도 이것 하나로 된다.
   * `scrapeGameStatsBackfill`과 같은 이유로 (경기당 이닝 수만큼 요청이 늘어나 시즌 전체는
   * 상당히 오래 걸림) 스케줄러에는 등록하지 않고 수동 트리거 전용으로 둔다.
   */
  async scrapePlayByPlayBackfill(seasonYear: number): Promise<ScrapeSummary> {
    const sourceName = 'naver-play-by-play-backfill';
    const startedAt = Date.now();

    try {
      const { data: finishedGames } = await this.gameService.findAll({
        seasonYear,
        status: GameStatus.FINISHED,
        limit: 1000,
      });
      if (finishedGames.length === 0) {
        throw new Error(`No FINISHED games found for season ${seasonYear}`);
      }

      let savedCount = 0;
      let failedGameCount = 0;

      for (const [index, game] of finishedGames.entries()) {
        if (index > 0) {
          await delay(BACKFILL_DELAY_MS);
        }
        try {
          const { saved } = await this.scrapeAndSavePlayByPlay(game);
          savedCount += saved;
        } catch (error) {
          failedGameCount++;
          this.logger.warn(
            `Failed to backfill plate appearances for ${game.id}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }

      const durationMs = Date.now() - startedAt;
      await this.scrapeSourceHealthService.log({
        sourceName,
        targetUrl: NAVER_RELAY_URL,
        status: ScrapeStatus.SUCCESS,
        httpStatusCode: 200,
        durationMs,
        itemsScraped: savedCount,
        errorMessage:
          failedGameCount > 0
            ? `${failedGameCount}/${finishedGames.length} games failed to backfill (see server logs)`
            : null,
        scrapedAt: new Date(),
      });
      return { itemsScraped: savedCount, durationMs };
    } catch (error) {
      await this.logFailure(sourceName, NAVER_RELAY_URL, startedAt, error);
      throw error;
    }
  }

  /**
   * 한 경기의 박스스코어 → 타석·이벤트 → 점수표 순으로 저장한다.
   *
   * 점수표가 있어야 경기 요약이 있다고 보므로(`GameLineScoreService` 참고) 점수표는
   * 종료된 경기에서, 투수 기록과 이벤트를 모두 저장한 뒤에만 마지막으로 저장한다. 그래서
   * 종료 경기의 박스스코어는 저녁 박스스코어 회차가 아니라 이 흐름에서 함께 받는다.
   *
   * 타자/투수 이름과 교체 선수 id는 relay 응답이 아니라 같은 경기의 박스스코어로 맞춘다
   * (`PlayByPlayScraper`의 클래스 doc 참고). 박스스코어 요청이 실패하면 이미 저장된
   * `game_stats`로 대신하고 점수표는 저장하지 않는다.
   */
  private async scrapeAndSavePlayByPlay(
    game: Game,
  ): Promise<{ scraped: number; saved: number }> {
    const gameId = game.id;
    let record: ScrapedGameRecord | null = null;
    let statsComplete = false;
    try {
      record = await this.gameStatsScraper.scrape(gameId, game.series);
      const { scraped, saved } = await this.saveGameStats(game, record.stats);
      statsComplete = scraped > 0 && scraped === saved;
    } catch (error) {
      this.logger.warn(
        `Box score scrape failed for game ${gameId}, using stored game stats for names: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const roster: RosterEntry[] =
      record?.stats ?? (await this.gameStatService.findByGameIds([gameId]));
    await delay(SAME_GAME_REQUEST_DELAY_MS);

    const scraped = await this.playByPlayScraper.scrape(
      gameId,
      game.series,
      game.homeTeamCode,
      game.awayTeamCode,
      roster,
    );
    const nameByPlayerId = new Map(
      roster
        .filter((stat) => stat.playerId !== null)
        .map((stat) => [stat.playerId as number, stat.playerName]),
    );
    const now = new Date();

    const plateAppearances = scraped.plateAppearances.map(
      (item) =>
        new PlateAppearance({
          id: 0,
          gameId: item.gameId,
          seasonYear: game.seasonYear,
          inning: item.inning,
          isTopInning: item.isTopInning,
          sequenceNo: item.sequenceNo,
          batterId: item.batterId,
          batterName: resolvePlayerName(nameByPlayerId, item.batterId),
          batterTeamCode: item.batterTeamCode,
          pitcherId: item.pitcherId,
          pitcherName: resolvePlayerName(nameByPlayerId, item.pitcherId),
          pitcherTeamCode: item.pitcherTeamCode,
          resultText: item.resultText,
          result: item.result,
          hitType: item.hitType,
          isAtBat: item.isAtBat,
          createdAt: now,
        }),
    );
    let savedCount = 0;
    try {
      await this.plateAppearanceService.upsertMany(plateAppearances);
      savedCount = plateAppearances.length;
    } catch (error) {
      this.logger.warn(
        `Batch upsert failed for plate appearances in game ${gameId} (${plateAppearances.length} items), falling back to per-item save: ${error instanceof Error ? error.message : String(error)}`,
      );
      for (const plateAppearance of plateAppearances) {
        try {
          await this.plateAppearanceService.upsert(plateAppearance);
          savedCount++;
        } catch (itemError) {
          this.logger.warn(
            `Failed to save plate appearance no=${plateAppearance.sequenceNo} for game ${gameId}: ${itemError instanceof Error ? itemError.message : String(itemError)}`,
          );
        }
      }
    }

    // 빈 응답으로 이미 저장된 이벤트를 지우지 않는다.
    let eventsSaved = false;
    if (scraped.events.length > 0) {
      const events = scraped.events.map(
        (item) =>
          new GameEvent({
            ...item,
            id: 0,
            seasonYear: game.seasonYear,
            createdAt: now,
          }),
      );
      try {
        await this.gameEventService.replaceByGameId(gameId, events);
        eventsSaved = true;
      } catch (error) {
        this.logger.warn(
          `Failed to save ${events.length} game events for game ${gameId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    if (game.status !== GameStatus.FINISHED) {
      return { scraped: plateAppearances.length, saved: savedCount };
    }
    if (!record || record.lineScores.length !== 2) {
      this.logger.warn(
        `Skipping line score for game ${gameId}: line score not found in box score`,
      );
    } else if (!statsComplete || !eventsSaved) {
      this.logger.warn(
        `Skipping line score for game ${gameId}: game stats or events were not fully saved`,
      );
    } else {
      // 점수표 저장 실패는 다음 회차에 다시 시도하면 되므로 타석 저장 결과를 무효로 하지 않는다.
      try {
        await this.gameLineScoreService.upsertMany(
          record.lineScores.map(
            (item) =>
              new GameLineScore({
                ...item,
                id: 0,
                scrapedAt: now,
                createdAt: now,
                updatedAt: now,
              }),
          ),
        );
      } catch (error) {
        this.logger.warn(
          `Failed to save line score for game ${gameId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    return { scraped: plateAppearances.length, saved: savedCount };
  }

  private async scrapeAndSaveGameStats(
    game: Game,
  ): Promise<{ scraped: number; saved: number }> {
    const { stats } = await this.gameStatsScraper.scrape(game.id, game.series);
    return this.saveGameStats(game, stats);
  }

  private async saveGameStats(
    game: Game,
    scraped: ScrapedGameStat[],
  ): Promise<{ scraped: number; saved: number }> {
    const gameId = game.id;
    const now = new Date();
    const stats = scraped.map(
      (item) =>
        new GameStat({
          id: 0,
          gameId: item.gameId,
          teamCode: item.teamCode,
          playerName: item.playerName,
          playerNo: null,
          playerId: item.playerId,
          statType: item.statType,
          atBats: item.atBats,
          hits: item.hits,
          doubles: null,
          triples: null,
          homeRuns: null,
          rbi: item.rbi,
          runs: item.runs,
          walks: null,
          hitByPitch: null,
          strikeouts: null,
          stolenBases: null,
          battingAverage: item.battingAverage,
          atBatsAgainst: item.atBatsAgainst,
          inningsPitched: item.inningsPitched,
          hitsAllowed: item.hitsAllowed,
          earnedRuns: item.earnedRuns,
          strikeoutsPitched: item.strikeoutsPitched,
          walksAllowed: item.walksAllowed,
          homeRunsAllowed: item.homeRunsAllowed,
          win: item.win,
          loss: item.loss,
          save: item.save,
          hold: item.hold,
          era: item.era,
          runsAllowed: item.runsAllowed,
          pitchCount: item.pitchCount,
          appearanceOrder: item.appearanceOrder,
          rawStats: null,
          createdAt: now,
          updatedAt: now,
        }),
    );

    let savedCount = 0;
    try {
      await this.gameStatService.upsertMany(stats);
      savedCount = stats.length;
    } catch (error) {
      this.logger.warn(
        `Batch upsert failed for game stats in game ${gameId} (${stats.length} items), falling back to per-item save: ${error instanceof Error ? error.message : String(error)}`,
      );
      for (const stat of stats) {
        try {
          await this.gameStatService.upsert(stat);
          savedCount++;
        } catch (itemError) {
          this.logger.warn(
            `Failed to save game stat for ${stat.playerName} (team ${stat.teamCode}): ${itemError instanceof Error ? itemError.message : String(itemError)}`,
          );
        }
      }
    }

    return { scraped: stats.length, saved: savedCount };
  }

  /**
   * teamCode를 생략하면 KBO 10개 구단 전체를 순회하며 스크래핑한다.
   * 요청 간 지연을 둬 대상 사이트에 과도한 부하를 주지 않는다.
   */
  async scrapeRoster(teamCode?: string): Promise<ScrapeSummary> {
    const sourceName = 'kbo-player-roster';
    const startedAt = Date.now();
    const targetTeams = teamCode ? [resolveKboTeamByCode(teamCode)] : KBO_TEAMS;
    const now = new Date();

    try {
      let scrapedCount = 0;
      let savedCount = 0;

      for (const [index, team] of targetTeams.entries()) {
        if (index > 0) {
          await delay(500);
        }

        const scraped = await this.rosterScraper.scrape(team.code);
        scrapedCount += scraped.length;

        const players = scraped.map(
          (item) =>
            new Player({
              id: item.id,
              teamCode: item.teamCode,
              teamName: resolveKboTeamByCode(item.teamCode).fullName,
              name: item.name,
              position: item.position,
              backNumber: item.backNumber,
              birthDate: item.birthDate,
              heightCm: item.heightCm,
              weightKg: item.weightKg,
              school: item.school,
              createdAt: now,
              updatedAt: now,
            }),
        );
        try {
          await this.playerService.upsertMany(players);
          savedCount += players.length;
        } catch (error) {
          this.logger.warn(
            `Batch upsert failed for roster team ${team.code} (${players.length} items), falling back to per-item save: ${error instanceof Error ? error.message : String(error)}`,
          );
          for (const player of players) {
            try {
              await this.playerService.upsert(player);
              savedCount++;
            } catch (itemError) {
              this.logger.warn(
                `Failed to save player ${player.name} (${player.teamCode}): ${itemError instanceof Error ? itemError.message : String(itemError)}`,
              );
            }
          }
        }
      }

      if (scrapedCount === 0) {
        throw new Error('No roster rows scraped from source');
      }

      const durationMs = Date.now() - startedAt;
      const failedCount = scrapedCount - savedCount;
      await this.scrapeSourceHealthService.log({
        sourceName,
        targetUrl: ROSTER_SOURCE_URL,
        status: ScrapeStatus.SUCCESS,
        httpStatusCode: 200,
        durationMs,
        itemsScraped: savedCount,
        errorMessage:
          failedCount > 0
            ? `${failedCount}/${scrapedCount} roster rows failed to save (see server logs)`
            : null,
        scrapedAt: now,
      });
      return { itemsScraped: savedCount, durationMs };
    } catch (error) {
      await this.logFailure(sourceName, ROSTER_SOURCE_URL, startedAt, error);
      throw error;
    }
  }

  private async logFailure(
    sourceName: string,
    targetUrl: string,
    startedAt: number,
    error: unknown,
  ): Promise<void> {
    const durationMs = Date.now() - startedAt;
    const errorMessage = error instanceof Error ? error.message : String(error);
    this.logger.error(`${sourceName} scrape failed: ${errorMessage}`);
    try {
      await this.scrapeSourceHealthService.log({
        sourceName,
        targetUrl,
        status: ScrapeStatus.FAILURE,
        httpStatusCode: null,
        durationMs,
        itemsScraped: null,
        errorMessage,
        scrapedAt: new Date(),
      });
    } catch (logError) {
      this.logger.error(
        `Failed to record scrape failure for ${sourceName}: ${logError instanceof Error ? logError.message : String(logError)}`,
      );
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolvePlayerName(
  nameByPlayerId: Map<number, string>,
  playerId: number | null,
): string {
  if (playerId === null) return '';
  return nameByPlayerId.get(playerId) ?? `#${playerId}`;
}
