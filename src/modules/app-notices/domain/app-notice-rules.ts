import {
  APP_NOTICE_TYPES,
  AppNotice,
  AppNoticeStatus,
  AppNoticeType,
} from './entities/app-notice.entity';

export const TITLE_MAX_LENGTH = 30;
export const MESSAGE_MAX_LENGTH = 300;
export const VERSION_MAX_LENGTH = 16;

/** 공지에 저장하는 값. id와 만든·고친 시각은 저장소가 채운다. */
export interface AppNoticeData {
  type: AppNoticeType;
  title: string;
  message: string;
  enabled: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  minVersion: string | null;
}

export type AppNoticePatch = Partial<AppNoticeData>;

export type RuleResult<T> =
  { ok: true; value: T } | { ok: false; reason: string };

/** 겹치면 점검 → 강제 업데이트 → 그 외 순서로 하나만 띄운다. */
const TYPE_PRIORITY: Record<AppNoticeType, number> = {
  maintenance: 0,
  force_update: 1,
  etc: 2,
};

const VERSION_PATTERN = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** `2.1.0`을 [2, 1, 0]으로. 형식이 다르면 null. */
export function parseVersion(value: string): [number, number, number] | null {
  const match = VERSION_PATTERN.exec(value);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * 앱이 보낸 버전 이름. `2.1.0+19`처럼 빌드 번호가 붙어 와도 앞부분만 본다.
 * 쿼리 문자열에서 인코딩하지 않은 `+`는 공백으로 풀리므로 공백도 구분자로 본다.
 */
export function parseAppVersion(
  value: string | undefined,
): [number, number, number] | null {
  if (value === undefined) return null;
  return parseVersion(value.trim().split(/[+\s]/)[0]);
}

export function compareVersions(
  a: [number, number, number],
  b: [number, number, number],
): number {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

/** 종료가 지났으면 켜짐과 무관하게 `ended`, 그다음 꺼짐 `off`, 시작 전 `scheduled`, 나머지 `active`. */
export function noticeStatus(notice: AppNotice, now: Date): AppNoticeStatus {
  if (notice.endsAt !== null && notice.endsAt <= now) return 'ended';
  if (!notice.enabled) return 'off';
  if (notice.startsAt !== null && notice.startsAt > now) return 'scheduled';
  return 'active';
}

/**
 * 앱에 띄울 공지 하나. 지금 노출 중(`active`)이고, 강제 업데이트는 앱 버전이 최소 버전보다 낮을 때만 해당한다.
 * 앱 버전을 해석할 수 없으면 강제 업데이트 대상에서 뺀다. 같은 종류끼리는 최근에 고친 것.
 */
export function selectActiveNotice(
  notices: AppNotice[],
  now: Date,
  appVersion: string | undefined,
): AppNotice | null {
  const version = parseAppVersion(appVersion);
  const candidates = notices.filter((notice) => {
    if (noticeStatus(notice, now) !== 'active') return false;
    if (notice.type !== 'force_update') return true;
    const min =
      notice.minVersion === null ? null : parseVersion(notice.minVersion);
    return (
      version !== null && min !== null && compareVersions(version, min) < 0
    );
  });
  candidates.sort(
    (a, b) =>
      TYPE_PRIORITY[a.type] - TYPE_PRIORITY[b.type] ||
      b.updatedAt.getTime() - a.updatedAt.getTime() ||
      b.id - a.id,
  );
  return candidates[0] ?? null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseText(
  key: string,
  value: unknown,
  max: number,
): RuleResult<string> {
  if (typeof value !== 'string') {
    return { ok: false, reason: `${key} must be a string` };
  }
  const trimmed = value.trim();
  const length = [...trimmed].length;
  if (length < 1 || length > max) {
    return { ok: false, reason: `${key} must be 1-${max} characters` };
  }
  return { ok: true, value: trimmed };
}

function parseDate(key: string, value: unknown): RuleResult<Date | null> {
  if (value === null) return { ok: true, value: null };
  if (typeof value === 'string' && ISO_DATE_PATTERN.test(value)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return { ok: true, value: date };
  }
  return { ok: false, reason: `${key} must be an ISO 8601 date-time or null` };
}

/**
 * 요청 본문에서 보낸 필드만 형식 검증한다. 알 수 없는 필드는 무시한다.
 * 필수 여부와 필드 사이 조건은 `mergeNotice()`가 합친 결과로 본다.
 */
export function parseNoticePatch(body: unknown): RuleResult<AppNoticePatch> {
  if (!isPlainObject(body)) {
    return { ok: false, reason: 'body must be an object' };
  }
  const patch: AppNoticePatch = {};

  if (body.type !== undefined) {
    if (!(APP_NOTICE_TYPES as readonly unknown[]).includes(body.type)) {
      return {
        ok: false,
        reason: `type must be one of: ${APP_NOTICE_TYPES.join(', ')}`,
      };
    }
    patch.type = body.type as AppNoticeType;
  }
  if (body.title !== undefined) {
    const title = parseText('title', body.title, TITLE_MAX_LENGTH);
    if (!title.ok) return title;
    patch.title = title.value;
  }
  if (body.message !== undefined) {
    const message = parseText('message', body.message, MESSAGE_MAX_LENGTH);
    if (!message.ok) return message;
    patch.message = message.value;
  }
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') {
      return { ok: false, reason: 'enabled must be a boolean' };
    }
    patch.enabled = body.enabled;
  }
  for (const key of ['startsAt', 'endsAt'] as const) {
    if (body[key] === undefined) continue;
    const date = parseDate(key, body[key]);
    if (!date.ok) return date;
    patch[key] = date.value;
  }
  if (body.minVersion !== undefined) {
    const value = body.minVersion;
    if (
      value !== null &&
      (typeof value !== 'string' ||
        value.length > VERSION_MAX_LENGTH ||
        parseVersion(value) === null)
    ) {
      return {
        ok: false,
        reason: 'minVersion must be a version like 2.1.0 or null',
      };
    }
    patch.minVersion = value;
  }
  return { ok: true, value: patch };
}

/**
 * 기존 값(등록이면 null)에 patch를 합치고 필수 값과 필드 사이 조건을 본다.
 * 강제 업데이트가 아니면 최소 버전은 null로 저장한다.
 */
export function mergeNotice(
  base: AppNoticeData | null,
  patch: AppNoticePatch,
): RuleResult<AppNoticeData> {
  const merged = {
    enabled: false,
    startsAt: null,
    endsAt: null,
    minVersion: null,
    ...base,
    ...patch,
  };
  const { type, title, message } = merged;
  if (type === undefined) return { ok: false, reason: 'type is required' };
  if (title === undefined) return { ok: false, reason: 'title is required' };
  if (message === undefined) {
    return { ok: false, reason: 'message is required' };
  }
  if (
    merged.startsAt !== null &&
    merged.endsAt !== null &&
    merged.endsAt <= merged.startsAt
  ) {
    return { ok: false, reason: 'endsAt must be after startsAt' };
  }
  const minVersion = type === 'force_update' ? merged.minVersion : null;
  if (type === 'force_update' && minVersion === null) {
    return { ok: false, reason: 'minVersion is required for force_update' };
  }
  return {
    ok: true,
    value: {
      type,
      title,
      message,
      enabled: merged.enabled,
      startsAt: merged.startsAt,
      endsAt: merged.endsAt,
      minVersion,
    },
  };
}
