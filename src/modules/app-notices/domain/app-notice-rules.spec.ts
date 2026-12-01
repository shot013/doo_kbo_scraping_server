import {
  compareVersions,
  mergeNotice,
  noticeStatus,
  parseAppVersion,
  parseNoticePatch,
  parseVersion,
  selectActiveNotice,
} from './app-notice-rules';
import { AppNotice, AppNoticeProps } from './entities/app-notice.entity';

const now = new Date('2026-12-01T12:00:00Z');
const before = new Date('2026-12-01T11:00:00Z');
const after = new Date('2026-12-01T13:00:00Z');

function notice(props: Partial<AppNoticeProps>): AppNotice {
  return new AppNotice({
    id: 1,
    type: 'etc',
    title: '공지',
    message: '내용',
    enabled: true,
    startsAt: null,
    endsAt: null,
    minVersion: null,
    createdAt: before,
    updatedAt: before,
    ...props,
  });
}

describe('versions', () => {
  it('parses three-part version names only', () => {
    expect(parseVersion('2.10.0')).toEqual([2, 10, 0]);
    expect(parseVersion('2.1')).toBeNull();
    expect(parseVersion('2.1.0+19')).toBeNull();
    expect(parseVersion('v2.1.0')).toBeNull();
  });

  it('ignores the build number of the app version', () => {
    expect(parseAppVersion('2.1.0+19')).toEqual([2, 1, 0]);
    expect(parseAppVersion(' 2.1.0 ')).toEqual([2, 1, 0]);
    expect(parseAppVersion('2.1.0 19')).toEqual([2, 1, 0]);
    expect(parseAppVersion(undefined)).toBeNull();
    expect(parseAppVersion('abc')).toBeNull();
  });

  it('compares numerically, not as text', () => {
    expect(compareVersions([2, 10, 0], [2, 9, 9])).toBeGreaterThan(0);
    expect(compareVersions([2, 1, 0], [2, 1, 0])).toBe(0);
    expect(compareVersions([1, 9, 9], [2, 0, 0])).toBeLessThan(0);
  });
});

describe('noticeStatus', () => {
  it('reports ended before off, then scheduled, then active', () => {
    expect(noticeStatus(notice({ enabled: false, endsAt: before }), now)).toBe(
      'ended',
    );
    expect(noticeStatus(notice({ endsAt: now }), now)).toBe('ended');
    expect(noticeStatus(notice({ enabled: false }), now)).toBe('off');
    expect(noticeStatus(notice({ startsAt: after }), now)).toBe('scheduled');
    expect(noticeStatus(notice({ startsAt: now, endsAt: after }), now)).toBe(
      'active',
    );
    expect(noticeStatus(notice({}), now)).toBe('active');
  });
});

describe('selectActiveNotice', () => {
  it('returns null when nothing is showing', () => {
    expect(selectActiveNotice([], now, '2.1.0')).toBeNull();
    expect(
      selectActiveNotice(
        [
          notice({ enabled: false }),
          notice({ startsAt: after }),
          notice({ endsAt: before }),
        ],
        now,
        '2.1.0',
      ),
    ).toBeNull();
  });

  it('shows force update only below the minimum version', () => {
    const force = notice({ type: 'force_update', minVersion: '2.2.0' });
    expect(selectActiveNotice([force], now, '2.1.9')).toBe(force);
    expect(selectActiveNotice([force], now, '2.1.9+30')).toBe(force);
    expect(selectActiveNotice([force], now, '2.2.0')).toBeNull();
    expect(selectActiveNotice([force], now, '2.10.0')).toBeNull();
    expect(selectActiveNotice([force], now, undefined)).toBeNull();
    expect(selectActiveNotice([force], now, 'garbage')).toBeNull();
  });

  it('prefers maintenance, then force update, then etc', () => {
    const etc = notice({ id: 1, type: 'etc', updatedAt: after });
    const force = notice({
      id: 2,
      type: 'force_update',
      minVersion: '9.0.0',
      updatedAt: after,
    });
    const maintenance = notice({ id: 3, type: 'maintenance' });
    expect(selectActiveNotice([etc, force, maintenance], now, '2.1.0')).toBe(
      maintenance,
    );
    expect(selectActiveNotice([etc, force], now, '2.1.0')).toBe(force);
    expect(selectActiveNotice([etc, force], now, '9.0.0')).toBe(etc);
  });

  it('picks the most recently updated notice of the same type', () => {
    const older = notice({ id: 5, updatedAt: before });
    const newer = notice({ id: 4, updatedAt: now });
    expect(selectActiveNotice([older, newer], now, undefined)).toBe(newer);
    const tie = notice({ id: 6, updatedAt: now });
    expect(selectActiveNotice([newer, tie], now, undefined)).toBe(tie);
  });
});

describe('parseNoticePatch', () => {
  it('validates only the fields that are sent', () => {
    expect(parseNoticePatch({ enabled: true, extra: 1 })).toEqual({
      ok: true,
      value: { enabled: true },
    });
  });

  it('trims text and counts characters', () => {
    const result = parseNoticePatch({
      title: '  서버 점검  ',
      message: '첫 줄\n둘째 줄',
    });
    expect(result).toEqual({
      ok: true,
      value: { title: '서버 점검', message: '첫 줄\n둘째 줄' },
    });
    expect(parseNoticePatch({ title: '가'.repeat(30) }).ok).toBe(true);
    expect(parseNoticePatch({ title: '가'.repeat(31) })).toEqual({
      ok: false,
      reason: 'title must be 1-30 characters',
    });
    expect(parseNoticePatch({ title: '   ' }).ok).toBe(false);
    expect(parseNoticePatch({ message: 'a'.repeat(301) }).ok).toBe(false);
  });

  it('parses dates and versions', () => {
    const result = parseNoticePatch({
      startsAt: '2026-12-02T15:00:00Z',
      endsAt: null,
      minVersion: '2.1.0',
    });
    expect(result).toEqual({
      ok: true,
      value: {
        startsAt: new Date('2026-12-02T15:00:00Z'),
        endsAt: null,
        minVersion: '2.1.0',
      },
    });
  });

  it.each([
    [null, 'body must be an object'],
    [[], 'body must be an object'],
    [{ type: 'popup' }, 'type must be one of: maintenance, force_update, etc'],
    [{ title: 3 }, 'title must be a string'],
    [{ enabled: 'true' }, 'enabled must be a boolean'],
    [
      { startsAt: '2026-12-02' },
      'startsAt must be an ISO 8601 date-time or null',
    ],
    [
      { endsAt: '2026-13-40T99:99' },
      'endsAt must be an ISO 8601 date-time or null',
    ],
    [{ minVersion: '2.1' }, 'minVersion must be a version like 2.1.0 or null'],
    [{ minVersion: 210 }, 'minVersion must be a version like 2.1.0 or null'],
  ])('rejects %j', (body, reason) => {
    expect(parseNoticePatch(body)).toEqual({ ok: false, reason });
  });
});

describe('mergeNotice', () => {
  const base = {
    type: 'force_update' as const,
    title: '업데이트',
    message: '새 버전',
    enabled: true,
    startsAt: null,
    endsAt: null,
    minVersion: '2.1.0',
  };

  it('fills defaults when creating', () => {
    expect(
      mergeNotice(null, { type: 'etc', title: '공지', message: '내용' }),
    ).toEqual({
      ok: true,
      value: {
        type: 'etc',
        title: '공지',
        message: '내용',
        enabled: false,
        startsAt: null,
        endsAt: null,
        minVersion: null,
      },
    });
  });

  it('requires type, title and message', () => {
    expect(mergeNotice(null, { title: 't', message: 'm' })).toEqual({
      ok: false,
      reason: 'type is required',
    });
    expect(mergeNotice(null, { type: 'etc', message: 'm' })).toEqual({
      ok: false,
      reason: 'title is required',
    });
    expect(mergeNotice(null, { type: 'etc', title: 't' })).toEqual({
      ok: false,
      reason: 'message is required',
    });
  });

  it('requires the end to be after the start, including merged values', () => {
    expect(
      mergeNotice({ ...base, startsAt: after }, { endsAt: before }),
    ).toEqual({ ok: false, reason: 'endsAt must be after startsAt' });
    expect(mergeNotice(base, { startsAt: now, endsAt: now }).ok).toBe(false);
    expect(mergeNotice(base, { startsAt: now, endsAt: after }).ok).toBe(true);
  });

  it('requires minVersion for force update and clears it otherwise', () => {
    expect(mergeNotice(base, { minVersion: null })).toEqual({
      ok: false,
      reason: 'minVersion is required for force_update',
    });
    const changed = mergeNotice(base, { type: 'maintenance' });
    expect(changed.ok && changed.value.minVersion).toBeNull();
    const ignored = mergeNotice(null, {
      type: 'etc',
      title: 't',
      message: 'm',
      minVersion: '2.0.0',
    });
    expect(ignored.ok && ignored.value.minVersion).toBeNull();
  });

  it('keeps existing values when only enabled changes', () => {
    expect(mergeNotice(base, { enabled: false })).toEqual({
      ok: true,
      value: { ...base, enabled: false },
    });
  });
});
