import { Controller, Get, Query } from '@nestjs/common';
import { parsePositiveIntQuery } from '../../../common/http/query-params';
import { SeasonBattingStat } from '../domain/entities/season-batting-stat.entity';
import { SeasonPitchingStat } from '../domain/entities/season-pitching-stat.entity';
import { SeasonStatQueryDto } from './dto/season-stat-query.dto';
import { SeasonBattingStatService } from './season-batting-stat.service';
import { SeasonPitchingStatService } from './season-pitching-stat.service';
import { SeasonService } from '../../season/application/season.service';

@Controller('season-stats')
export class SeasonStatsController {
  constructor(
    private readonly seasonBattingStatService: SeasonBattingStatService,
    private readonly seasonPitchingStatService: SeasonPitchingStatService,
    private readonly seasonService: SeasonService,
  ) {}

  @Get('batters')
  async getBatters(
    @Query() query: SeasonStatQueryDto,
  ): Promise<{ data: SeasonBattingStat[] }> {
    const data = await this.seasonBattingStatService.findBySeasonYear({
      seasonYear: await this.resolveSeasonYear(query),
      limit: resolveLimit(query),
    });
    return { data };
  }

  @Get('pitchers')
  async getPitchers(
    @Query() query: SeasonStatQueryDto,
  ): Promise<{ data: SeasonPitchingStat[] }> {
    const data = await this.seasonPitchingStatService.findBySeasonYear({
      seasonYear: await this.resolveSeasonYear(query),
      limit: resolveLimit(query),
    });
    return { data };
  }

  private resolveSeasonYear(query: SeasonStatQueryDto): Promise<number> {
    return this.seasonService.resolveSeasonYear(
      parsePositiveIntQuery('seasonYear', query.seasonYear),
    );
  }
}

function resolveLimit(query: SeasonStatQueryDto): number | undefined {
  return parsePositiveIntQuery('limit', query.limit);
}
