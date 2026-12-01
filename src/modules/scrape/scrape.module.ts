import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { GameEventsModule } from '../game-events/game-events.module';
import { GameLineScoresModule } from '../game-line-scores/game-line-scores.module';
import { GamePreviewModule } from '../game-preview/game-preview.module';
import { GameStatsModule } from '../game-stats/game-stats.module';
import { GameModule } from '../game/game.module';
import { PlateAppearancesModule } from '../plate-appearances/plate-appearances.module';
import { PlayerMovementsModule } from '../player-movements/player-movements.module';
import { PlayersModule } from '../players/players.module';
import { ScrapeSourceHealthModule } from '../scrape-source-health/scrape-source-health.module';
import { SeasonStatsModule } from '../season-stats/season-stats.module';
import { StandingsModule } from '../standings/standings.module';
import { PlayerMovementScrapeService } from './application/player-movement-scrape.service';
import { ScrapeController } from './application/scrape.controller';
import { ScrapeStatusController } from './application/scrape-status.controller';
import { ScrapeStatusService } from './application/scrape-status.service';
import { ScrapeScheduler } from './application/scrape.scheduler';
import { ScrapeService } from './application/scrape.service';
import { GamePreviewScraper } from './infrastructure/scrapers/game-preview.scraper';
import { GameStatsScraper } from './infrastructure/scrapers/game-stats.scraper';
import { GameScraper } from './infrastructure/scrapers/game.scraper';
import { NaverBrowserClient } from './infrastructure/scrapers/naver-browser.client';
import { PlayByPlayScraper } from './infrastructure/scrapers/play-by-play.scraper';
import { PlayerTransactionScraper } from './infrastructure/scrapers/player-transaction.scraper';
import { RosterScraper } from './infrastructure/scrapers/roster.scraper';
import { SeasonStatsScraper } from './infrastructure/scrapers/season-stats.scraper';
import { StandingsScraper } from './infrastructure/scrapers/standings.scraper';

@Module({
  imports: [
    AdminAuthModule,
    GameModule,
    GamePreviewModule,
    GameStatsModule,
    GameEventsModule,
    GameLineScoresModule,
    PlateAppearancesModule,
    PlayersModule,
    PlayerMovementsModule,
    StandingsModule,
    SeasonStatsModule,
    ScrapeSourceHealthModule,
  ],
  controllers: [ScrapeController, ScrapeStatusController],
  providers: [
    ScrapeService,
    ScrapeScheduler,
    ScrapeStatusService,
    PlayerMovementScrapeService,
    NaverBrowserClient,
    GameScraper,
    GamePreviewScraper,
    StandingsScraper,
    GameStatsScraper,
    PlayByPlayScraper,
    RosterScraper,
    SeasonStatsScraper,
    PlayerTransactionScraper,
  ],
})
export class ScrapeModule {}
