import { Module } from '@nestjs/common';
import { PlayersModule } from '../players/players.module';
import { SeasonStatsModule } from '../season-stats/season-stats.module';
import { RecordsController } from './application/records.controller';
import { RecordsService } from './application/records.service';
import { SeasonModule } from '../season/season.module';

@Module({
  imports: [SeasonModule, SeasonStatsModule, PlayersModule],
  controllers: [RecordsController],
  providers: [RecordsService],
})
export class RecordsModule {}
