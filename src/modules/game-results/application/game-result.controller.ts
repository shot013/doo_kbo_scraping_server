import { Controller, Get, Query } from '@nestjs/common';
import { parseDateQuery } from '../../../common/http/query-params';
import { GameResultQueryDto } from './dto/game-result-query.dto';
import { GameResultService, GameResultsResponse } from './game-result.service';

@Controller('game-results')
export class GameResultController {
  constructor(private readonly gameResultService: GameResultService) {}

  @Get('recent')
  findRecent(@Query() query: GameResultQueryDto): Promise<GameResultsResponse> {
    return this.gameResultService.getRecentResults(
      parseDateQuery('date', query.date),
    );
  }
}
