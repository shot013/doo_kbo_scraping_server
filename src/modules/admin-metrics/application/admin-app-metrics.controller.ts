import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminAuthGuard } from '../../admin-auth/application/admin-auth.guard';
import { AppMetricsService } from '../../app-metrics/application/app-metrics.service';
import {
  parseAdminInterval,
  parseAdminPage,
  parseAdminRange,
  parseInstallEventsQuery,
  parseInstallId,
} from './admin-query';

type Q = Record<string, string | undefined>;

function filterOf(q: Q) {
  return {
    appVersion: q.appVersion || undefined,
    platform: q.platform || undefined,
  };
}

/** 앱 지표 조회(3단계). 한 사용자(installs/:installId) 조회를 빼고 모든 API가 선택 필터 appVersion, platform을 받는다. */
@Controller('admin/app')
@UseGuards(AdminAuthGuard)
export class AdminAppMetricsController {
  constructor(private readonly appMetrics: AppMetricsService) {}

  @Get('meta')
  meta() {
    return this.appMetrics.meta();
  }

  @Get('starts')
  starts(@Query() q: Q) {
    const range = parseAdminRange(q.from, q.to);
    return this.appMetrics.starts(
      range,
      parseAdminInterval(q.interval, range),
      filterOf(q),
    );
  }

  @Get('screens')
  screens(@Query() q: Q) {
    return this.appMetrics.screens(parseAdminRange(q.from, q.to), filterOf(q));
  }

  @Get('screens/timeseries')
  screenTimeseries(@Query() q: Q) {
    const range = parseAdminRange(q.from, q.to);
    return this.appMetrics.screenTimeseries(
      range,
      parseAdminInterval(q.interval, range),
      filterOf(q),
      q.name || undefined,
    );
  }

  @Get('screens/referrers')
  screenReferrers(@Query() q: Q) {
    if (!q.name) throw new BadRequestException('name is required');
    return this.appMetrics.screenReferrers(
      parseAdminRange(q.from, q.to),
      filterOf(q),
      q.name,
    );
  }

  @Get('actions')
  actions(@Query() q: Q) {
    return this.appMetrics.actions(parseAdminRange(q.from, q.to), filterOf(q));
  }

  @Get('actions/timeseries')
  actionTimeseries(@Query() q: Q) {
    const range = parseAdminRange(q.from, q.to);
    const names = (q.names ?? '')
      .split(',')
      .map((n) => n.trim())
      .filter((n) => n.length > 0);
    return this.appMetrics.actionTimeseries(
      range,
      parseAdminInterval(q.interval, range),
      filterOf(q),
      names,
    );
  }

  @Get('errors/summary')
  errorSummary(@Query() q: Q) {
    return this.appMetrics.errorSummary(
      parseAdminRange(q.from, q.to),
      filterOf(q),
    );
  }

  @Get('errors')
  errors(@Query() q: Q) {
    const { page, limit } = parseAdminPage(q.page, q.limit);
    return this.appMetrics.errors(
      parseAdminRange(q.from, q.to),
      { ...filterOf(q), name: q.name || undefined },
      page,
      limit,
    );
  }

  /** 사용자 목록. 기간·필터 안의 사용자를 기간과 상관없는 마지막 사용이 늦은 순으로. */
  @Get('installs')
  installs(@Query() q: Q) {
    const { page, limit } = parseAdminPage(q.page, q.limit);
    return this.appMetrics.installs(
      parseAdminRange(q.from, q.to),
      filterOf(q),
      page,
      limit,
    );
  }

  /** 사용자 기록 창 요약. 조회 기간·필터를 받지 않는다. */
  @Get('installs/:installId')
  install(@Param('installId') installId: string) {
    return this.appMetrics.install(parseInstallId(installId));
  }

  /** 사용자 기록 창의 기록(최근 90일, 최신순, 100개씩). */
  @Get('installs/:installId/events')
  installEvents(@Param('installId') installId: string, @Query() q: Q) {
    const { cursor, limit } = parseInstallEventsQuery(q);
    return this.appMetrics.installEvents(
      parseInstallId(installId),
      cursor,
      limit,
    );
  }
}
