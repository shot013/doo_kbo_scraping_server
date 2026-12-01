import { Module } from '@nestjs/common';
import { GameModule } from '../game/game.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GameStatsModule } from '../game-stats/game-stats.module';
import { PlateAppearancesModule } from '../plate-appearances/plate-appearances.module';
import { SeasonStatsModule } from '../season-stats/season-stats.module';
import { PlayerController } from './application/player.controller';
import { PlayerService } from './application/player.service';
import { PLAYER_REPOSITORY } from './domain/repositories/player.repository';
import { PlayerOrmEntity } from './infrastructure/orm/player.orm-entity';
import { PlayerRepositoryImpl } from './infrastructure/repositories/player.repository.impl';

@Module({
  imports: [
    GameModule,
    TypeOrmModule.forFeature([PlayerOrmEntity]),
    SeasonStatsModule,
    GameStatsModule,
    PlateAppearancesModule,
  ],
  controllers: [PlayerController],
  providers: [
    PlayerService,
    { provide: PLAYER_REPOSITORY, useClass: PlayerRepositoryImpl },
  ],
  exports: [PlayerService, PLAYER_REPOSITORY],
})
export class PlayersModule {}
