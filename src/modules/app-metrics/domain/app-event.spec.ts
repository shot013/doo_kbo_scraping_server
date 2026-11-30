import {
  kstDay,
  kstDayRange,
  parseAppEvent,
  parseAppEventBatch,
} from './app-event';

const now = new Date('2026-11-30T08:00:00Z');
const valid = {
  eventId: '6F1D1C2E-8A55-4E5B-9A3F-2B6C1D0E9F11',
  eventType: 'screen',
  name: '/game-summary',
  route: '/game-summary',
  previousRoute: '/home',
  params: { tab: 'lineup' },
  installId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222',
  appVersion: '2.0.1',
  platform: 'android',
  osVersion: '14',
  occurredAt: '2026-11-30T07:59:00.123Z',
};

describe('parseAppEventBatch', () => {
  it('rejects a body without an events array', () => {
    expect(parseAppEventBatch({ logs: [] })).toEqual({
      ok: false,
      reason: 'events must be an array',
    });
    expect(parseAppEventBatch(null).ok).toBe(false);
  });

  it('rejects empty and oversized batches', () => {
    expect(parseAppEventBatch({ events: [] }).ok).toBe(false);
    expect(
      parseAppEventBatch({ events: new Array<unknown>(101).fill({}) }).ok,
    ).toBe(false);
    expect(
      parseAppEventBatch({ events: new Array<unknown>(100).fill({}) }).ok,
    ).toBe(true);
  });
});

describe('parseAppEvent', () => {
  it('accepts a valid event and normalizes uuids to lower case', () => {
    const result = parseAppEvent(valid, now);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event).toMatchObject({
      eventId: '6f1d1c2e-8a55-4e5b-9a3f-2b6c1d0e9f11',
      eventType: 'screen',
      previousRoute: '/home',
      params: { tab: 'lineup' },
    });
    expect(result.event.occurredAt.toISOString()).toBe(valid.occurredAt);
  });

  it('allows null optional fields', () => {
    const result = parseAppEvent(
      {
        ...valid,
        eventType: 'start',
        route: null,
        previousRoute: undefined,
        params: null,
        osVersion: null,
      },
      now,
    );
    expect(result.ok && result.event).toMatchObject({
      route: null,
      previousRoute: null,
      params: null,
      osVersion: null,
    });
  });

  it.each([
    [{ eventId: 'abc' }, 'eventId must be a UUID'],
    [{ eventType: 'click' }, 'eventType must be one of'],
    [{ name: '' }, 'name must be a non-empty string'],
    [{ name: undefined }, 'name is required'],
    [{ name: 'x'.repeat(101) }, 'name must be at most 100'],
    [{ params: ['a'] }, 'params must be an object'],
    [{ params: { m: 'x'.repeat(1000) } }, 'params must be at most 1000'],
    [{ installId: 'not-a-uuid' }, 'installId must be a UUID'],
    [{ sessionId: undefined }, 'sessionId must be a UUID'],
    [{ appVersion: undefined }, 'appVersion is required'],
    [{ platform: 'web' }, 'platform must be one of'],
    [{ occurredAt: 'yesterday' }, 'occurredAt must be an ISO 8601'],
    [{ occurredAt: '2026-11-22T07:59:00Z' }, 'occurredAt must be within'],
    [{ occurredAt: '2026-11-30T08:11:00Z' }, 'occurredAt must be within'],
  ])('rejects %j', (patch, reason) => {
    const result = parseAppEvent({ ...valid, ...patch }, now);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain(reason);
  });

  it('rejects non-object events', () => {
    expect(parseAppEvent('x', now).ok).toBe(false);
  });
});

describe('kst day helpers', () => {
  it('cuts days at midnight Korean time', () => {
    expect(kstDay(new Date('2026-11-29T14:59:59Z'))).toBe('2026-11-29');
    expect(kstDay(new Date('2026-11-29T15:00:00Z'))).toBe('2026-11-30');
  });

  it('counts the Korean days a range touches', () => {
    expect(
      kstDayRange(
        new Date('2026-11-29T15:00:00Z'),
        new Date('2026-11-30T15:00:00Z'),
      ),
    ).toEqual({ fromDay: '2026-11-30', toDay: '2026-11-30', dayCount: 1 });
    expect(
      kstDayRange(
        new Date('2026-11-29T08:00:00Z'),
        new Date('2026-11-30T08:00:00Z'),
      ),
    ).toEqual({ fromDay: '2026-11-29', toDay: '2026-11-30', dayCount: 2 });
  });
});
