import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AdminAuthGuard } from '../../admin-auth/application/admin-auth.guard';
import { DbMetricsService } from '../../db-metrics/application/db-metrics.service';
import {
  parseAdminInterval,
  parseAdminLimit,
  parseAdminRange,
  parseDbQueryId,
  parseDbSortBy,
} from './admin-query';

type Q = Record<string, string | undefined>;

/** 관리자 웹 DB 화면 (KAN-41). */
@Controller('admin/db')
@UseGuards(AdminAuthGuard)
export class AdminDbMetricsController {
  constructor(private readonly dbMetrics: DbMetricsService) {}

  @Get('queries')
  async queries(@Query() q: Q) {
    const range = parseAdminRange(q.from, q.to);
    const [enabled, result] = await Promise.all([
      this.dbMetrics.isEnabled(),
      this.dbMetrics.queries(
        range,
        parseDbSortBy(q.sortBy),
        parseAdminLimit(q.limit),
      ),
    ]);
    return {
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      enabled,
      ...result,
    };
  }

  @Get('timeseries')
  async timeseries(@Query() q: Q) {
    const range = parseAdminRange(q.from, q.to);
    const interval = parseAdminInterval(q.interval, range);
    return {
      interval,
      items: await this.dbMetrics.timeseries(
        range,
        interval,
        parseDbQueryId(q.queryId),
      ),
    };
  }
}
