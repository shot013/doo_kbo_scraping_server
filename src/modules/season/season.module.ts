import { Module } from '@nestjs/common';
import { GameModule } from '../game/game.module';
import { SeasonService } from './application/season.service';

@Module({
  imports: [GameModule],
  providers: [SeasonService],
  exports: [SeasonService],
})
export class SeasonModule {}
