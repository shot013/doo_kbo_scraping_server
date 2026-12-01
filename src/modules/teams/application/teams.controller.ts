import { Controller, Get, Param, Query, UseInterceptors } from '@nestjs/common';
import { CacheInterceptor } from '@nestjs/cache-manager';
import { parsePositiveIntQuery } from '../../../common/http/query-params';
import {
  TeamDetailResponse,
  TeamsService,
  TeamSummaryResponse,
} from './teams.service';
import { SeasonService } from '../../season/application/season.service';

@UseInterceptors(CacheInterceptor)
@Controller('teams')
export class TeamsController {
  constructor(
    private readonly teamsService: TeamsService,
    private readonly seasonService: SeasonService,
  ) {}

  @Get()
  async findAll(
    @Query('seasonYear') seasonYearRaw?: string,
  ): Promise<{ data: TeamSummaryResponse[] }> {
    const data = await this.teamsService.getTeams(
      await this.resolveSeasonYear(seasonYearRaw),
    );
    return { data };
  }

  @Get(':code')
  async findOne(
    @Param('code') code: string,
    @Query('seasonYear') seasonYearRaw?: string,
  ): Promise<TeamDetailResponse> {
    return this.teamsService.getTeamDetail(
      code.toUpperCase(),
      await this.resolveSeasonYear(seasonYearRaw),
    );
  }

  private resolveSeasonYear(seasonYearRaw?: string): Promise<number> {
    return this.seasonService.resolveSeasonYear(
      parsePositiveIntQuery('seasonYear', seasonYearRaw),
    );
  }
}
