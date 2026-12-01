import {
  BadRequestException,
  Body,
  Controller,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AdminAuthGuard } from '../../admin-auth/application/admin-auth.guard';
import { SeasonService } from '../../season/application/season.service';
import { ScrapeGamePreviewRequestDto } from './dto/scrape-game-preview-request.dto';
import { ScrapeGameStatsRequestDto } from './dto/scrape-game-stats-request.dto';
import { ScrapeRequestDto } from './dto/scrape-request.dto';
import { ScrapeRosterRequestDto } from './dto/scrape-roster-request.dto';
import { ScrapeService, ScrapeSummary } from './scrape.service';

@Controller('scrape')
@UseGuards(AdminAuthGuard)
export class ScrapeController {
  constructor(
    private readonly scrapeService: ScrapeService,
    private readonly seasonService: SeasonService,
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
    @Body() body?: ScrapeRequestDto,
  ): Promise<ScrapeSummary> {
    return this.scrapeService.scrapeSeasonStats(
      await this.seasonService.resolveSeasonYear(body?.seasonYear),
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
