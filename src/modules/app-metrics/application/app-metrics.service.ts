import { Inject, Injectable } from '@nestjs/common';
import {
  buildPaginatedResult,
  PaginatedResult,
} from '../../../common/pagination/pagination';
import { kstDay, kstDayRange, kstDayStart } from '../domain/app-event';
import {
  APP_METRICS_REPOSITORY,
  AppInterval,
  AppMetricFilter,
  AppMetricRange,
  AppStoredEvent,
} from '../domain/repositories/app-metrics.repository';
import type { AppMetricsRepository } from '../domain/repositories/app-metrics.repository';

export interface AppErrorItem {
  id: number;
  occurredAt: string;
  name: string;
  route: string | null;
  appVersion: string | null;
  platform: string | null;
  osVersion: string | null;
  message: string | null;
  params: Record<string, unknown> | null;
}

export interface AppStartPoint {
  time: string;
  startCount: number;
  userCount: number;
  newInstallCount: number;
}

const DEFAULT_ACTION_SERIES = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

function errorMessage(params: Record<string, unknown> | null): string | null {
  const message = params?.message;
  return typeof message === 'string' ? message : null;
}

function toErrorItem(row: AppStoredEvent): AppErrorItem {
  return {
    id: row.id,
    occurredAt: row.occurredAt.toISOString(),
    name: row.name,
    route: row.route,
    appVersion: row.appVersion,
    platform: row.platform,
    osVersion: row.osVersion,
    message: errorMessage(row.params),
    params: row.params,
  };
}

function rangeJson(range: AppMetricRange) {
  return { from: range.from.toISOString(), to: range.to.toISOString() };
}

/** 관리자 화면용 앱 지표 조회. 순위·추이는 집계 테이블, 사용자 수와 오류 목록은 원본·날짜별 설치에서 읽는다. */
@Injectable()
export class AppMetricsService {
  constructor(
    @Inject(APP_METRICS_REPOSITORY)
    private readonly repository: AppMetricsRepository,
  ) {}

  async meta() {
    const meta = await this.repository.meta();
    return {
      collectionStartedAt: meta.firstDay
        ? kstDayStart(meta.firstDay).toISOString()
        : null,
      appVersions: meta.appVersions,
      platforms: meta.platforms,
    };
  }

  async starts(
    range: AppMetricRange,
    interval: AppInterval,
    filter: AppMetricFilter,
  ) {
    const { fromDay, toDay, dayCount } = kstDayRange(range.from, range.to);
    const [startRows, userCount, daily, versions, osVersions, hourlyUsers] =
      await Promise.all([
        this.repository.aggregate({
          ...range,
          filter,
          eventType: 'start',
          groupBy: ['time'],
          interval,
        }),
        this.repository.countUsers(range, filter),
        this.repository.dailyUsers(fromDay, toDay, filter),
        this.repository.usersByVersion(fromDay, toDay, filter),
        this.repository.usersByOs(fromDay, toDay, filter),
        interval === 'hour'
          ? this.repository.countUsersByHour(range, filter)
          : Promise.resolve([]),
      ]);

    const points = new Map<string, AppStartPoint>();
    const point = (time: Date): AppStartPoint => {
      const key = time.toISOString();
      let p = points.get(key);
      if (!p) {
        p = { time: key, startCount: 0, userCount: 0, newInstallCount: 0 };
        points.set(key, p);
      }
      return p;
    };
    for (const row of startRows) {
      if (row.time) point(row.time).startCount = row.count;
    }
    if (interval === 'hour') {
      for (const row of hourlyUsers) point(row.time).userCount = row.userCount;
    } else {
      for (const row of daily) {
        const p = point(kstDayStart(row.day));
        p.userCount = row.userCount;
        p.newInstallCount = row.newInstallCount;
      }
    }

    const dailyUserSum = daily.reduce((sum, d) => sum + d.userCount, 0);
    return {
      ...rangeJson(range),
      interval,
      totals: {
        startCount: startRows.reduce((sum, r) => sum + r.count, 0),
        userCount,
        newInstallCount: daily.reduce((sum, d) => sum + d.newInstallCount, 0),
        avgDailyUserCount:
          dailyUserSum > 0
            ? Math.round((dailyUserSum / dayCount) * 10) / 10
            : null,
      },
      items: [...points.values()].sort((a, b) => a.time.localeCompare(b.time)),
      versions,
      osVersions,
    };
  }

  async screens(range: AppMetricRange, filter: AppMetricFilter) {
    const rows = await this.repository.aggregate({
      ...range,
      filter,
      eventType: 'screen',
      groupBy: ['name'],
    });
    return {
      ...rangeJson(range),
      items: rows.map((r) => ({ name: r.name as string, viewCount: r.count })),
    };
  }

  async screenTimeseries(
    range: AppMetricRange,
    interval: AppInterval,
    filter: AppMetricFilter,
    name: string | undefined,
  ) {
    const rows = await this.repository.aggregate({
      ...range,
      filter,
      eventType: 'screen',
      groupBy: ['time'],
      interval,
      names: name ? [name] : undefined,
    });
    return {
      interval,
      items: rows.map((r) => ({
        time: (r.time as Date).toISOString(),
        viewCount: r.count,
      })),
    };
  }

  async screenReferrers(
    range: AppMetricRange,
    filter: AppMetricFilter,
    name: string,
  ) {
    const rows = await this.repository.aggregate({
      ...range,
      filter,
      eventType: 'screen',
      groupBy: ['previousRoute'],
      names: [name],
    });
    return {
      name,
      items: rows.map((r) => ({
        previousRoute: r.previousRoute ?? null,
        count: r.count,
      })),
    };
  }

  async actions(range: AppMetricRange, filter: AppMetricFilter) {
    const rows = await this.repository.aggregate({
      ...range,
      filter,
      eventType: 'action',
      groupBy: ['name'],
    });
    return {
      ...rangeJson(range),
      items: rows.map((r) => ({ name: r.name as string, count: r.count })),
    };
  }

  async actionTimeseries(
    range: AppMetricRange,
    interval: AppInterval,
    filter: AppMetricFilter,
    names: string[],
  ) {
    let selected = names;
    if (selected.length === 0) {
      const top = await this.repository.aggregate({
        ...range,
        filter,
        eventType: 'action',
        groupBy: ['name'],
      });
      selected = top
        .slice(0, DEFAULT_ACTION_SERIES)
        .map((r) => r.name as string);
    }
    if (selected.length === 0) return { interval, items: [] };

    const rows = await this.repository.aggregate({
      ...range,
      filter,
      eventType: 'action',
      groupBy: ['time', 'name'],
      interval,
      names: selected,
    });
    return {
      interval,
      items: rows.map((r) => ({
        time: (r.time as Date).toISOString(),
        name: r.name as string,
        count: r.count,
      })),
    };
  }

  async errorSummary(range: AppMetricRange, filter: AppMetricFilter) {
    const query = { ...range, filter, eventType: 'error' as const };
    const [byType, byScreen, byVersion, userCount] = await Promise.all([
      this.repository.aggregate({ ...query, groupBy: ['name'] }),
      this.repository.aggregate({ ...query, groupBy: ['route'] }),
      this.repository.aggregate({ ...query, groupBy: ['appVersion'] }),
      this.repository.countUsers(range, filter, 'error'),
    ]);
    return {
      ...rangeJson(range),
      totals: {
        errorCount: byType.reduce((sum, r) => sum + r.count, 0),
        userCount,
      },
      byType: byType.map((r) => ({ name: r.name as string, count: r.count })),
      byScreen: byScreen.map((r) => ({
        route: r.route ?? null,
        count: r.count,
      })),
      byVersion: byVersion.map((r) => ({
        appVersion: r.appVersion as string,
        count: r.count,
      })),
    };
  }

  async errors(
    range: AppMetricRange,
    filter: AppMetricFilter & { name?: string },
    page: number,
    limit: number,
  ): Promise<PaginatedResult<AppErrorItem>> {
    const [rows, total] = await this.repository.findErrors(
      range,
      filter,
      (page - 1) * limit,
      limit,
    );
    return buildPaginatedResult(rows.map(toErrorItem), total, page, limit);
  }

  /** 개요 화면용. 오늘·어제는 기간과 상관없이 한국 날짜 기준. */
  async overview(range: AppMetricRange, now: Date = new Date()) {
    const today = kstDay(now);
    const yesterday = kstDay(new Date(now.getTime() - DAY_MS));
    const [daily, errors] = await Promise.all([
      this.repository.dailyUsers(yesterday, today, {}),
      this.repository.aggregate({
        ...range,
        filter: {},
        eventType: 'error',
        groupBy: [],
      }),
    ]);
    const usersOn = (day: string) =>
      daily.find((d) => d.day === day)?.userCount ?? 0;
    return {
      todayUserCount: usersOn(today),
      yesterdayUserCount: usersOn(yesterday),
      errorCount: errors.reduce((sum, r) => sum + r.count, 0),
    };
  }

  async recentErrors(range: AppMetricRange, take: number) {
    const [rows] = await this.repository.findErrors(range, {}, 0, take);
    return rows.map(toErrorItem);
  }
}
