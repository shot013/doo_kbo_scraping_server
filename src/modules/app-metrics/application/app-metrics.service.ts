import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  buildPaginatedResult,
  PaginatedResult,
} from '../../../common/pagination/pagination';
import { kstDay, kstDayRange, kstDayStart } from '../domain/app-event';
import {
  APP_METRICS_REPOSITORY,
  AppInterval,
  AppMetricFilter,
  AppInstallProfile,
  AppMetricRange,
  AppStoredEvent,
} from '../domain/repositories/app-metrics.repository';
import { APP_EVENT_RETENTION_DAYS } from './app-metrics.retention';
import type { AppMetricsRepository } from '../domain/repositories/app-metrics.repository';

export interface AppErrorItem {
  id: number;
  occurredAt: string;
  name: string;
  route: string | null;
  installId: string | null;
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

/** 기간과 상관없는 한 설치의 값. 목록과 기록 창 요약이 같은 값을 쓴다. */
interface AppInstallBase {
  installId: string;
  firstSeenDate: string;
  lastUsedAt: string | null;
  lastUsedDate: string;
  appVersion: string;
  platform: string;
  osVersion: string | null;
}

export interface AppInstallItem extends AppInstallBase {
  activeDays: number;
}

export interface AppInstallSummary extends AppInstallBase {
  activeDays: number;
  sessionCount: number;
  errorCount: number;
}

export interface AppInstallEventItem {
  id: number;
  occurredAt: string;
  type: string;
  name: string;
  route: string | null;
  previousRoute: string | null;
  message: string | null;
  params: Record<string, unknown> | null;
  sessionId: string | null;
  appVersion: string | null;
  platform: string | null;
  osVersion: string | null;
}

export interface AppInstallEventPage {
  installId: string;
  items: AppInstallEventItem[];
  hasOlder: boolean;
  hasNewer: boolean;
  /** around로 찾은 기록의 id. around가 없거나 찾지 못했으면 null. */
  anchorId: number | null;
}

/** 기록 창 커서. 하나만 준다. 모두 원본 기록 id. */
export interface AppInstallEventCursor {
  before?: number;
  after?: number;
  around?: number;
}

const DEFAULT_ACTION_SERIES = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
/** around로 열 때 그 기록 위에 함께 보일 더 새 기록 수. */
const AROUND_NEWER = 10;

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
    installId: row.installId,
    appVersion: row.appVersion,
    platform: row.platform,
    osVersion: row.osVersion,
    message: errorMessage(row.params),
    params: row.params,
  };
}

function toInstallEventItem(row: AppStoredEvent): AppInstallEventItem {
  return {
    id: row.id,
    occurredAt: row.occurredAt.toISOString(),
    type: row.eventType,
    name: row.name,
    route: row.route,
    previousRoute: row.previousRoute,
    message: row.eventType === 'error' ? errorMessage(row.params) : null,
    params: row.params,
    sessionId: row.sessionId,
    appVersion: row.appVersion,
    platform: row.platform,
    osVersion: row.osVersion,
  };
}

function toInstallBase(profile: AppInstallProfile): AppInstallBase {
  const lastRawDay = profile.lastUsedAt ? kstDay(profile.lastUsedAt) : null;
  const days = [profile.lastSeenDay, lastRawDay, profile.firstSeenDay].filter(
    (d): d is string => d !== null,
  );
  return {
    installId: profile.installId,
    firstSeenDate: profile.firstSeenDay,
    lastUsedAt: profile.lastUsedAt ? profile.lastUsedAt.toISOString() : null,
    lastUsedDate: days.reduce((a, b) => (a > b ? a : b)),
    appVersion: profile.appVersion,
    platform: profile.platform,
    osVersion: profile.osVersion,
  };
}

function retentionStart(now: Date): Date {
  return new Date(now.getTime() - APP_EVENT_RETENTION_DAYS * DAY_MS);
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

  /** 사용자 목록. 줄은 기간·필터 안의 사용자(starts의 totals.userCount와 같은 수), 값과 순서는 기간과 상관없는 전체 기준. */
  async installs(
    range: AppMetricRange,
    filter: AppMetricFilter,
    page: number,
    limit: number,
  ): Promise<PaginatedResult<AppInstallItem>> {
    const [rows, total] = await this.repository.findInstalls(
      range,
      filter,
      (page - 1) * limit,
      limit,
    );
    const profiles = new Map(
      (await this.repository.installProfiles(rows.map((r) => r.installId))).map(
        (p) => [p.installId, p],
      ),
    );
    const items: AppInstallItem[] = [];
    for (const row of rows) {
      const profile = profiles.get(row.installId);
      if (profile) {
        items.push({ ...toInstallBase(profile), activeDays: row.activeDays });
      }
    }
    return buildPaginatedResult(items, total, page, limit);
  }

  /** 기록 창 요약. 실행 수와 오류 수는 최근 90일. */
  async install(
    installId: string,
    now: Date = new Date(),
  ): Promise<AppInstallSummary> {
    const [[profile], activity] = await Promise.all([
      this.repository.installProfiles([installId]),
      this.repository.installActivity(installId, retentionStart(now)),
    ]);
    if (!profile) throw new NotFoundException('install not found');
    return {
      ...toInstallBase(profile),
      activeDays: profile.dayCount,
      ...activity,
    };
  }

  /**
   * 기록 창의 원본 기록(최근 90일, 최신순). 커서가 없으면 최신 limit개,
   * before/after는 그 기록보다 오래된/새 것, around는 그 기록이 있는 자리.
   */
  async installEvents(
    installId: string,
    cursor: AppInstallEventCursor,
    limit: number,
    now: Date = new Date(),
  ): Promise<AppInstallEventPage> {
    const since = retentionStart(now);
    const base = { installId, since };
    const page = (
      rows: AppStoredEvent[],
      hasOlder: boolean,
      hasNewer: boolean,
      anchorId: number | null = null,
    ): AppInstallEventPage => ({
      installId,
      items: rows.map(toInstallEventItem),
      hasOlder,
      hasNewer,
      anchorId,
    });

    if (cursor.before !== undefined) {
      const position = await this.repository.findInstallEvent(
        installId,
        cursor.before,
        since,
      );
      // 가장 오래된 기록이 그사이 90일 보관에서 지워졌으면 더 오래된 기록도 없다.
      if (!position) return page([], false, true);
      const rows = await this.repository.findInstallEvents({
        ...base,
        direction: 'older',
        position,
        take: limit + 1,
      });
      return page(rows.slice(0, limit), rows.length > limit, true);
    }

    if (cursor.after !== undefined) {
      const position = await this.repository.findInstallEvent(
        installId,
        cursor.after,
        since,
      );
      if (!position) {
        throw new BadRequestException(`event ${cursor.after} not found`);
      }
      const rows = await this.repository.findInstallEvents({
        ...base,
        direction: 'newer',
        position,
        take: limit + 1,
      });
      return page(rows.slice(0, limit).reverse(), true, rows.length > limit);
    }

    const latest = await this.repository.findInstallEvents({
      ...base,
      direction: 'older',
      take: limit + 1,
    });
    const first = page(latest.slice(0, limit), latest.length > limit, false);
    if (cursor.around === undefined) return first;
    if (first.items.some((item) => item.id === cursor.around)) {
      return { ...first, anchorId: cursor.around };
    }
    const anchor = await this.repository.findInstallEvent(
      installId,
      cursor.around,
      since,
    );
    if (!anchor) return first;

    const newerTake = Math.min(AROUND_NEWER, limit - 1);
    const olderTake = limit - 1 - newerTake;
    const [newer, older] = await Promise.all([
      this.repository.findInstallEvents({
        ...base,
        direction: 'newer',
        position: anchor,
        take: newerTake,
      }),
      this.repository.findInstallEvents({
        ...base,
        direction: 'older',
        position: anchor,
        take: olderTake + 1,
      }),
    ]);
    // 최신 limit개 밖이므로 위로 limit개보다 많은 새 기록이 있다.
    return page(
      [...newer.reverse(), anchor, ...older.slice(0, olderTake)],
      older.length > olderTake,
      true,
      anchor.id,
    );
  }

  async recentErrors(range: AppMetricRange, take: number) {
    const [rows] = await this.repository.findErrors(range, {}, 0, take);
    return rows.map(toErrorItem);
  }
}
