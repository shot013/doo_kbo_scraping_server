import { Controller, Get, Query, UseInterceptors } from '@nestjs/common';
import { CacheInterceptor } from '@nestjs/cache-manager';
import { parsePositiveIntQuery } from '../../../common/http/query-params';
import { RecordQueryDto } from './dto/record-query.dto';
import {
  BatterRecordResponse,
  PitcherRecordResponse,
  RecordsService,
} from './records.service';

@UseInterceptors(CacheInterceptor)
@Controller('records')
export class RecordsController {
  constructor(private readonly recordsService: RecordsService) {}

  @Get('batters')
  getBatters(
    @Query() query: RecordQueryDto,
  ): Promise<{ data: BatterRecordResponse[] }> {
    return this.recordsService
      .getBatterLeaders(resolveSeasonYear(query), resolveLimit(query))
      .then((data) => ({ data }));
  }

  @Get('pitchers')
  getPitchers(
    @Query() query: RecordQueryDto,
  ): Promise<{ data: PitcherRecordResponse[] }> {
    return this.recordsService
      .getPitcherLeaders(resolveSeasonYear(query), resolveLimit(query))
      .then((data) => ({ data }));
  }
}

function resolveSeasonYear(query: RecordQueryDto): number {
  return (
    parsePositiveIntQuery('seasonYear', query.seasonYear) ??
    new Date().getFullYear()
  );
}

function resolveLimit(query: RecordQueryDto): number | undefined {
  return parsePositiveIntQuery('limit', query.limit);
}
