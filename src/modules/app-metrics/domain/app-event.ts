export const APP_EVENT_TYPES = ['start', 'screen', 'action', 'error'] as const;
export type AppEventType = (typeof APP_EVENT_TYPES)[number];

export const APP_PLATFORMS = ['android', 'ios'] as const;
export type AppPlatform = (typeof APP_PLATFORMS)[number];

export const MAX_EVENTS_PER_BATCH = 100;
export const MAX_PARAMS_JSON_LENGTH = 1000;
const MAX_NAME_LENGTH = 100;
const MAX_ROUTE_LENGTH = 255;
const MAX_APP_VERSION_LENGTH = 32;
const MAX_OS_VERSION_LENGTH = 64;
const MAX_PAST_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FUTURE_MS = 10 * 60 * 1000;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 형식 검증을 통과한 앱 이벤트 한 건 (정책서 6.3 "사용 지표 수집 형식"). */
export interface AppEventInput {
  eventId: string;
  eventType: AppEventType;
  name: string;
  route: string | null;
  previousRoute: string | null;
  params: Record<string, unknown> | null;
  installId: string;
  sessionId: string;
  appVersion: string;
  platform: AppPlatform;
  osVersion: string | null;
  occurredAt: Date;
}

export type AppEventParseResult =
  { ok: true; event: AppEventInput } | { ok: false; reason: string };

export type AppEventBatchParseResult =
  { ok: true; items: unknown[] } | { ok: false; reason: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 묶음 전체의 모양만 본다. 이벤트 하나하나는 parseAppEvent로 따로 거른다. */
export function parseAppEventBatch(body: unknown): AppEventBatchParseResult {
  if (!isPlainObject(body) || !Array.isArray(body.events)) {
    return { ok: false, reason: 'events must be an array' };
  }
  if (body.events.length === 0) {
    return { ok: false, reason: 'events must not be empty' };
  }
  if (body.events.length > MAX_EVENTS_PER_BATCH) {
    return {
      ok: false,
      reason: `events must not exceed ${MAX_EVENTS_PER_BATCH} items`,
    };
  }
  return { ok: true, items: body.events };
}

/*
 * 앱은 4xx를 받으면 묶음을 버리므로, 잘못된 이벤트 하나 때문에 묶음 전체를 거절하지 않고
 * 이벤트 단위로 거른다. 사용자 식별 정보 필드는 받지 않는다.
 */
export function parseAppEvent(raw: unknown, now: Date): AppEventParseResult {
  if (!isPlainObject(raw)) return { ok: false, reason: 'event must be object' };

  const uuid = (key: string): string | null => {
    const value = raw[key];
    return typeof value === 'string' && UUID_PATTERN.test(value)
      ? value.toLowerCase()
      : null;
  };
  const text = (
    key: string,
    max: number,
    required: boolean,
  ):
    | { error: string; value?: undefined }
    | { error?: undefined; value: string | null } => {
    const value = raw[key];
    if (value === undefined || value === null) {
      return required ? { error: `${key} is required` } : { value: null };
    }
    if (typeof value !== 'string' || value.length === 0) {
      return { error: `${key} must be a non-empty string` };
    }
    if (value.length > max) {
      return { error: `${key} must be at most ${max} characters` };
    }
    return { value };
  };

  const eventId = uuid('eventId');
  if (!eventId) return { ok: false, reason: 'eventId must be a UUID' };

  const eventType = raw.eventType;
  if (!APP_EVENT_TYPES.includes(eventType as AppEventType)) {
    return {
      ok: false,
      reason: `eventType must be one of: ${APP_EVENT_TYPES.join(', ')}`,
    };
  }

  const name = text('name', MAX_NAME_LENGTH, true);
  if (name.error !== undefined) return { ok: false, reason: name.error };
  const route = text('route', MAX_ROUTE_LENGTH, false);
  if (route.error !== undefined) return { ok: false, reason: route.error };
  const previousRoute = text('previousRoute', MAX_ROUTE_LENGTH, false);
  if (previousRoute.error !== undefined) {
    return { ok: false, reason: previousRoute.error };
  }

  const params = raw.params;
  if (params !== undefined && params !== null) {
    if (!isPlainObject(params)) {
      return { ok: false, reason: 'params must be an object or null' };
    }
    if (JSON.stringify(params).length > MAX_PARAMS_JSON_LENGTH) {
      return {
        ok: false,
        reason: `params must be at most ${MAX_PARAMS_JSON_LENGTH} characters as JSON`,
      };
    }
  }

  const installId = uuid('installId');
  if (!installId) return { ok: false, reason: 'installId must be a UUID' };
  const sessionId = uuid('sessionId');
  if (!sessionId) return { ok: false, reason: 'sessionId must be a UUID' };

  const appVersion = text('appVersion', MAX_APP_VERSION_LENGTH, true);
  if (appVersion.error !== undefined)
    return { ok: false, reason: appVersion.error };

  const platform = raw.platform;
  if (!APP_PLATFORMS.includes(platform as AppPlatform)) {
    return {
      ok: false,
      reason: `platform must be one of: ${APP_PLATFORMS.join(', ')}`,
    };
  }

  const osVersion = text('osVersion', MAX_OS_VERSION_LENGTH, false);
  if (osVersion.error !== undefined)
    return { ok: false, reason: osVersion.error };

  const occurredAtRaw = raw.occurredAt;
  const occurredAt =
    typeof occurredAtRaw === 'string' ? new Date(occurredAtRaw) : null;
  if (!occurredAt || Number.isNaN(occurredAt.getTime())) {
    return { ok: false, reason: 'occurredAt must be an ISO 8601 date-time' };
  }
  const offset = occurredAt.getTime() - now.getTime();
  if (offset < -MAX_PAST_MS || offset > MAX_FUTURE_MS) {
    return {
      ok: false,
      reason: 'occurredAt must be within the last 7 days',
    };
  }

  return {
    ok: true,
    event: {
      eventId,
      eventType: eventType as AppEventType,
      name: name.value as string,
      route: route.value,
      previousRoute: previousRoute.value,
      params: params ?? null,
      installId,
      sessionId,
      appVersion: appVersion.value as string,
      platform: platform as AppPlatform,
      osVersion: osVersion.value,
      occurredAt,
    },
  };
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 한국 날짜(YYYY-MM-DD). 하루 단위 집계와 사용자 수의 날짜 경계. */
export function kstDay(at: Date): string {
  return new Date(at.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 한국 날짜의 0시를 UTC 시각으로. */
export function kstDayStart(day: string): Date {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() - KST_OFFSET_MS);
}

/** 기간이 걸친 한국 날짜의 첫날과 마지막 날(둘 다 포함). */
export function kstDayRange(
  from: Date,
  to: Date,
): { fromDay: string; toDay: string; dayCount: number } {
  const fromDay = kstDay(from);
  const toDay = kstDay(new Date(to.getTime() - 1));
  const dayCount =
    Math.round(
      (kstDayStart(toDay).getTime() - kstDayStart(fromDay).getTime()) /
        (24 * 60 * 60 * 1000),
    ) + 1;
  return { fromDay, toDay, dayCount };
}
