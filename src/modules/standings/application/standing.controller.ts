import { Controller, Get, Query, UseInterceptors } from '@nestjs/common';
import { CacheInterceptor } from '@nestjs/cache-manager';
import { parsePositiveIntQuery } from '../../../common/http/query-params';
import { PaginatedResult } from '../../../common/pagination/pagination';
import { Standing } from '../domain/entities/standing.entity';
import { StandingSortField } from '../domain/repositories/standing.repository';
import { StandingQueryDto } from './dto/standing-query.dto';
import { StandingService } from './standing.service';
import { SeasonService } from '../../season/application/season.service';

@UseInterceptors(CacheInterceptor)
@Controller('standings')
export class StandingController {
  constructor(
    private readonly standingService: StandingService,
    private readonly seasonService: SeasonService,
  ) {}

  @Get()
  async findBySeasonYear(
    @Query() query: StandingQueryDto,
  ): Promise<PaginatedResult<Standing>> {
    const seasonYear = await this.seasonService.resolveSeasonYear(
      parsePositiveIntQuery('seasonYear', query.seasonYear),
    );
    return this.standingService.findBySeasonYear({
      seasonYear,
      page: query.page ? Number(query.page) : undefined,
      limit: query.limit ? Number(query.limit) : undefined,
      sortBy: query.sortBy as StandingSortField | undefined,
      sortOrder: query.sortOrder === 'DESC' ? 'DESC' : undefined,
    });
  }
}
