import { AppEventInput, AppEventType } from '../app-event';

export const APP_METRICS_REPOSITORY = Symbol('APP_METRICS_REPOSITORY');

export type AppInterval = 'hour' | 'day';

export interface AppMetricRange {
  from: Date;
  to: Date;
}

export interface AppMetricFilter {
  appVersion?: string;
  platform?: string;
}

/** 1시간 구간 하나의 (종류, 이름, 화면, 직전 화면, 앱 버전, 플랫폼)별 횟수. 빈 값은 ''. */
export interface AppEventBucket {
  bucketStart: Date;
  eventType: AppEventType;
  name: string;
  route: string;
  previousRoute: string;
  appVersion: string;
  platform: string;
  eventCount: number;
}

/** 한국 날짜 하루에 이벤트를 보낸 설치 한 건. 그날 처음 받은 이벤트의 버전·OS를 쓴다. */
export interface AppDailyInstall {
  day: string;
  installId: string;
  appVersion: string;
  platform: string;
  osVersion: string | null;
}

export type AppEventGroupKey =
  'time' | 'eventType' | 'name' | 'route' | 'previousRoute' | 'appVersion';

export interface AppEventAggregateQuery extends AppMetricRange {
  filter: AppMetricFilter;
  groupBy: AppEventGroupKey[];
  eventType?: AppEventType;
  interval?: AppInterval;
  names?: string[];
}

/** 키 필드는 groupBy에 넣은 것만 채워진다. 빈 route·previousRoute는 null. */
export interface AppEventAggregate {
  time?: Date;
  eventType?: AppEventType;
  name?: string;
  route?: string | null;
  previousRoute?: string | null;
  appVersion?: string;
  count: number;
}

export interface AppDailyUsers {
  day: string;
  userCount: number;
  newInstallCount: number;
}

export interface AppStoredEvent {
  id: number;
  eventType: string;
  name: string;
  route: string | null;
  previousRoute: string | null;
  installId: string | null;
  sessionId: string | null;
  appVersion: string | null;
  platform: string | null;
  osVersion: string | null;
  params: Record<string, unknown> | null;
  occurredAt: Date;
}

/** 사용자 목록 한 줄. 기간 안에 원본 기록이 있는 설치만 든다. */
export interface AppInstallListRow {
  installId: string;
  /** 기간 안 원본 기록의 한국 날짜 수. */
  activeDays: number;
}

/** 한 설치의 기간과 상관없는 값. 날짜는 날짜별 설치, 시각과 최근 버전은 원본(90일)에서 읽는다. */
export interface AppInstallProfile {
  installId: string;
  /** 날짜별 설치의 첫날. 없으면 원본의 첫 기록 날짜. */
  firstSeenDay: string;
  /** 날짜별 설치의 마지막 날. */
  lastSeenDay: string | null;
  /** 날짜별 설치의 전체 날짜 수. */
  dayCount: number;
  /** 원본의 가장 마지막 기록 시각. 원본이 지워졌으면 null. */
  lastUsedAt: Date | null;
  /** 가장 최근 기록의 값(원본, 없으면 날짜별 설치). */
  appVersion: string;
  platform: string;
  osVersion: string | null;
}

/** 원본 정렬 키. 최신순은 (occurredAt DESC, id DESC). */
export interface AppEventPosition {
  occurredAt: Date;
  id: number;
}

export interface AppInstallEventQuery {
  installId: string;
  since: Date;
  /** older는 최신순으로 position보다 오래된 것, newer는 오래된 순으로 position보다 새 것. */
  direction: 'older' | 'newer';
  position?: AppEventPosition;
  take: number;
}

export interface AppMetricsMeta {
  firstDay: string | null;
  appVersions: string[];
  platforms: string[];
}

export interface AppMetricsRepository {
  /** 처음 받은 eventId만 저장하고, 저장된 이벤트의 eventId를 돌려준다. */
  insertEvents(events: AppEventInput[]): Promise<Set<string>>;
  upsertBuckets(buckets: AppEventBucket[]): Promise<void>;
  insertDailyInstalls(rows: AppDailyInstall[]): Promise<void>;

  aggregate(query: AppEventAggregateQuery): Promise<AppEventAggregate[]>;
  /** 원본 기준 고유 installId 수. eventType을 주면 그 종류만. */
  countUsers(
    range: AppMetricRange,
    filter: AppMetricFilter,
    eventType?: AppEventType,
  ): Promise<number>;
  /** 원본 기준 한 시간(한국) 단위 고유 installId 수. */
  countUsersByHour(
    range: AppMetricRange,
    filter: AppMetricFilter,
  ): Promise<{ time: Date; userCount: number }[]>;
  dailyUsers(
    fromDay: string,
    toDay: string,
    filter: AppMetricFilter,
  ): Promise<AppDailyUsers[]>;
  usersByVersion(
    fromDay: string,
    toDay: string,
    filter: AppMetricFilter,
  ): Promise<{ appVersion: string; userCount: number }[]>;
  usersByOs(
    fromDay: string,
    toDay: string,
    filter: AppMetricFilter,
  ): Promise<
    { platform: string; osVersion: string | null; userCount: number }[]
  >;
  meta(): Promise<AppMetricsMeta>;
  findErrors(
    range: AppMetricRange,
    filter: AppMetricFilter & { name?: string },
    skip: number,
    take: number,
  ): Promise<[AppStoredEvent[], number]>;

  /** 기간 안에 기록을 보낸 설치를 전체 기준 마지막 기록이 늦은 순으로. 전체 줄 수와 함께. */
  findInstalls(
    range: AppMetricRange,
    filter: AppMetricFilter,
    skip: number,
    take: number,
  ): Promise<[AppInstallListRow[], number]>;
  /** 날짜별 설치나 원본에 한 번이라도 있는 설치만 돌려준다. */
  installProfiles(installIds: string[]): Promise<AppInstallProfile[]>;
  /** since 이후 원본의 실행 수와 오류 수. */
  installActivity(
    installId: string,
    since: Date,
  ): Promise<{ sessionCount: number; errorCount: number }>;
  findInstallEvent(
    installId: string,
    id: number,
    since: Date,
  ): Promise<AppStoredEvent | null>;
  findInstallEvents(query: AppInstallEventQuery): Promise<AppStoredEvent[]>;

  /** 기준 시각보다 오래된 1시간 집계를 하루(KST) 집계로 합친다. 합친 원래 행 수를 돌려준다. */
  rollUpToDaily(before: Date): Promise<number>;
  deleteEventsBefore(before: Date): Promise<number>;
}
