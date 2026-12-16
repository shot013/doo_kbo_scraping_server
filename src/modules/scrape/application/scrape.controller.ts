import {
  BadRequestException,
  Body,
  Controller,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AdminAuthGuard } from '../../admin-auth/application/admin-auth.guard';
import { SeasonService } from '../../game/application/season.service';
import { ScrapeGamePreviewRequestDto } from './dto/scrape-game-preview-request.dto';
import { ScrapeGameStatsRequestDto } from './dto/scrape-game-stats-request.dto';
import { ScrapeRequestDto } from './dto/scrape-request.dto';
import { ScrapeRosterRequestDto } from './dto/scrape-roster-request.dto';
import {
  MAX_REQUEST_DELAY_MS,
  MIN_REQUEST_DELAY_MS,
  parseRequestDelayMs,
  ScrapeSeasonStatsRequestDto,
} from './dto/scrape-season-stats-request.dto';
import { PlayerMovementScrapeService } from './player-movement-scrape.service';
import { ScrapeService, ScrapeSummary } from './scrape.service';

@Controller('scrape')
@UseGuards(AdminAuthGuard)
export class ScrapeController {
  constructor(
    private readonly scrapeService: ScrapeService,
    private readonly seasonService: SeasonService,
    private readonly playerMovementScrapeService: PlayerMovementScrapeService,
  ) {}

  @Post('games')
  async scrapeGames(@Body() body?: ScrapeRequestDto): Promise<ScrapeSummary> {
    return this.scrapeService.scrapeGames(
      await this.seasonService.resolveSeasonYear(body?.seasonYear),
      body?.gameMonth,
    );
  }

  @Post('game-previews')
  scrapeGamePreviews(
    @Body() body?: ScrapeGamePreviewRequestDto,
  ): Promise<ScrapeSummary> {
    return this.scrapeService.scrapeGamePreviews(body?.gameDate);
  }

  @Post('standings')
  async scrapeStandings(
    @Body() body?: ScrapeRequestDto,
  ): Promise<ScrapeSummary> {
    return this.scrapeService.scrapeStandings(
      await this.seasonService.resolveSeasonYear(body?.seasonYear),
    );
  }

  @Post('season-stats')
  async scrapeSeasonStats(
    @Body() body?: ScrapeSeasonStatsRequestDto,
  ): Promise<ScrapeSummary> {
    const requestDelayMs = parseRequestDelayMs(body?.requestDelayMs);
    if (requestDelayMs === null) {
      throw new BadRequestException(
        `requestDelayMs must be an integer between ${MIN_REQUEST_DELAY_MS} and ${MAX_REQUEST_DELAY_MS}`,
      );
    }
    return this.scrapeService.scrapeSeasonStats(
      await this.seasonService.resolveSeasonYear(body?.seasonYear),
      requestDelayMs,
    );
  }

  @Post('game-stats')
  scrapeGameStats(
    @Body() body?: ScrapeGameStatsRequestDto,
  ): Promise<ScrapeSummary> {
    if (!body?.gameId) {
      throw new BadRequestException('gameId is required');
    }
    return this.scrapeService.scrapeGameStats(body.gameId);
  }

  @Post('game-stats/backfill')
  async scrapeGameStatsBackfill(
    @Body() body?: ScrapeRequestDto,
  ): Promise<ScrapeSummary> {
    return this.scrapeService.scrapeGameStatsBackfill(
      await this.seasonService.resolveSeasonYear(body?.seasonYear),
    );
  }

  @Post('roster')
  scrapeRoster(@Body() body?: ScrapeRosterRequestDto): Promise<ScrapeSummary> {
    return this.scrapeService.scrapeRoster(body?.teamCode);
  }

  /** 올해(1월에는 지난해도) KBO 선수 이동 현황을 받는다. 크론과 같은 동작이다. */
  @Post('player-movements')
  scrapePlayerMovements(): Promise<ScrapeSummary> {
    return this.playerMovementScrapeService.scrape();
  }

  @Post('play-by-play')
  scrapePlayByPlay(
    @Body() body?: ScrapeGameStatsRequestDto,
  ): Promise<ScrapeSummary> {
    if (!body?.gameId) {
      throw new BadRequestException('gameId is required');
    }
    return this.scrapeService.scrapePlayByPlay(body.gameId);
  }

  @Post('play-by-play/backfill')
  async scrapePlayByPlayBackfill(
    @Body() body?: ScrapeRequestDto,
  ): Promise<ScrapeSummary> {
    return this.scrapeService.scrapePlayByPlayBackfill(
      await this.seasonService.resolveSeasonYear(body?.seasonYear),
    );
  }
}
