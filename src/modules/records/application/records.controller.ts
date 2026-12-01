import { Controller, Get, Query, UseInterceptors } from '@nestjs/common';
import { CacheInterceptor } from '@nestjs/cache-manager';
import { parsePositiveIntQuery } from '../../../common/http/query-params';
import { RecordQueryDto } from './dto/record-query.dto';
import {
  BatterRecordResponse,
  PitcherRecordResponse,
  RecordsService,
} from './records.service';
import { SeasonService } from '../../season/application/season.service';

@UseInterceptors(CacheInterceptor)
@Controller('records')
export class RecordsController {
  constructor(
    private readonly recordsService: RecordsService,
    private readonly seasonService: SeasonService,
  ) {}

  @Get('batters')
  async getBatters(
    @Query() query: RecordQueryDto,
  ): Promise<{ data: BatterRecordResponse[] }> {
    const data = await this.recordsService.getBatterLeaders(
      await this.resolveSeasonYear(query),
      resolveLimit(query),
    );
    return { data };
  }

  @Get('pitchers')
  async getPitchers(
    @Query() query: RecordQueryDto,
  ): Promise<{ data: PitcherRecordResponse[] }> {
    const data = await this.recordsService.getPitcherLeaders(
      await this.resolveSeasonYear(query),
      resolveLimit(query),
    );
    return { data };
  }

  private resolveSeasonYear(query: RecordQueryDto): Promise<number> {
    return this.seasonService.resolveSeasonYear(
      parsePositiveIntQuery('seasonYear', query.seasonYear),
    );
  }
}

function resolveLimit(query: RecordQueryDto): number | undefined {
  return parsePositiveIntQuery('limit', query.limit);
}
