import { Controller, Get, Param, Query, UseInterceptors } from '@nestjs/common';
import { CacheInterceptor } from '@nestjs/cache-manager';
import { parsePositiveIntQuery } from '../../../common/http/query-params';
import {
  TeamDetailResponse,
  TeamsService,
  TeamSummaryResponse,
} from './teams.service';

@UseInterceptors(CacheInterceptor)
@Controller('teams')
export class TeamsController {
  constructor(private readonly teamsService: TeamsService) {}

  @Get()
  async findAll(
    @Query('seasonYear') seasonYearRaw?: string,
  ): Promise<{ data: TeamSummaryResponse[] }> {
    const data = await this.teamsService.getTeams(
      resolveSeasonYear(seasonYearRaw),
    );
    return { data };
  }

  @Get(':code')
  findOne(
    @Param('code') code: string,
    @Query('seasonYear') seasonYearRaw?: string,
  ): Promise<TeamDetailResponse> {
    return this.teamsService.getTeamDetail(
      code.toUpperCase(),
      resolveSeasonYear(seasonYearRaw),
    );
  }
}

function resolveSeasonYear(seasonYearRaw?: string): number {
  return (
    parsePositiveIntQuery('seasonYear', seasonYearRaw) ??
    new Date().getFullYear()
  );
}
