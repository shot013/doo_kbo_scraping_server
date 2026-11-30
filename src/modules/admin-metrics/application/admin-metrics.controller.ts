import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AdminAuthGuard } from '../../admin-auth/application/admin-auth.guard';
import { AdminMetricsService } from './admin-metrics.service';
import {
  parseAdminInterval,
  parseAdminPage,
  parseAdminRange,
  parseAdminScope,
} from './admin-query';

type Q = Record<string, string | undefined>;

@Controller('admin')
@UseGuards(AdminAuthGuard)
export class AdminMetricsController {
  constructor(private readonly service: AdminMetricsService) {}

  @Get('overview')
  overview(@Query() q: Q) {
    return this.service.overview(
      parseAdminRange(q.from, q.to),
      parseAdminScope(q.scope),
    );
  }

  @Get('server/endpoints')
  serverEndpoints(@Query() q: Q) {
    return this.service.serverEndpoints(
      parseAdminRange(q.from, q.to),
      parseAdminScope(q.scope),
    );
  }

  @Get('server/timeseries')
  serverTimeseries(@Query() q: Q) {
    const range = parseAdminRange(q.from, q.to);
    return this.service.serverTimeseries(
      range,
      parseAdminInterval(q.interval, range),
      { method: q.method || undefined, route: q.route || undefined },
      parseAdminScope(q.scope),
    );
  }

  @Get('server/status-codes')
  serverStatusCodes(@Query() q: Q) {
    const range = parseAdminRange(q.from, q.to);
    return this.service.serverStatusCodes(
      range,
      parseAdminInterval(q.interval, range),
      parseAdminScope(q.scope),
    );
  }

  @Get('server/errors')
  serverErrors(@Query() q: Q) {
    const { page, limit } = parseAdminPage(q.page, q.limit);
    return this.service.serverErrors(
      parseAdminRange(q.from, q.to),
      page,
      limit,
      parseAdminScope(q.scope),
    );
  }

  @Get('scrape/sources')
  scrapeSources(@Query() q: Q) {
    return this.service.scrapeSources(parseAdminRange(q.from, q.to));
  }

  @Get('scrape/timeseries')
  scrapeTimeseries(@Query() q: Q) {
    const range = parseAdminRange(q.from, q.to);
    return this.service.scrapeTimeseries(
      range,
      parseAdminInterval(q.interval, range),
    );
  }

  @Get('scrape/errors')
  scrapeErrors(@Query() q: Q) {
    const { page, limit } = parseAdminPage(q.page, q.limit);
    return this.service.scrapeErrors(
      parseAdminRange(q.from, q.to),
      q.sourceName || undefined,
      page,
      limit,
    );
  }
}
