import { Module } from '@nestjs/common';
import { GameModule } from '../game/game.module';
import { PlayersModule } from '../players/players.module';
import { SeasonStatsModule } from '../season-stats/season-stats.module';
import { RecordsController } from './application/records.controller';
import { RecordsService } from './application/records.service';

@Module({
  imports: [GameModule, SeasonStatsModule, PlayersModule],
  controllers: [RecordsController],
  providers: [RecordsService],
})
export class RecordsModule {}
