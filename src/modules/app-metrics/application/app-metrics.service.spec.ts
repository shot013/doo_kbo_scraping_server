import { BadRequestException, NotFoundException } from '@nestjs/common';
import type {
  AppInstallEventQuery,
  AppInstallProfile,
  AppMetricsRepository,
  AppStoredEvent,
} from '../domain/repositories/app-metrics.repository';
import { AppMetricsService } from './app-metrics.service';

const INSTALL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOW = new Date('2026-12-18T05:00:00Z');
const SINCE = new Date('2026-09-19T05:00:00Z');

/** id가 클수록 오래된 기록 (id 1이 가장 최신, 1분 간격). */
function events(count: number): AppStoredEvent[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    eventType: i % 10 === 4 ? 'error' : 'screen',
    name: i % 10 === 4 ? 'flutter_error' : 'home',
    route: 'home',
    previousRoute: null,
    installId: INSTALL,
    sessionId: '22222222-2222-4222-8222-222222222222',
    appVersion: '2.3.1',
    platform: 'android',
    osVersion: '14',
    params: i % 10 === 4 ? { message: `boom ${i + 1}` } : null,
    occurredAt: new Date(NOW.getTime() - i * 60_000),
  }));
}

/** 메모리의 기록으로 리포지토리의 커서 조회를 흉내 낸다. */
function fakeRepository(rows: AppStoredEvent[], profiles: AppInstallProfile[]) {
  const newestFirst = (a: AppStoredEvent, b: AppStoredEvent) =>
    b.occurredAt.getTime() - a.occurredAt.getTime() || b.id - a.id;
  const repo = {
    findInstallEvent: jest.fn((_install: string, id: number) =>
      Promise.resolve(rows.find((r) => r.id === id) ?? null),
    ),
    findInstallEvents: jest.fn((q: AppInstallEventQuery) => {
      const sorted = [...rows].sort(newestFirst);
      const p = q.position;
      const picked =
        q.direction === 'older'
          ? sorted.filter((r) => !p || newestFirst(p, r) < 0)
          : sorted.filter((r) => p && newestFirst(p, r) > 0).reverse();
      return Promise.resolve(picked.slice(0, q.take));
    }),
    installProfiles: jest.fn(() => Promise.resolve(profiles)),
    installActivity: jest.fn(() =>
      Promise.resolve({ sessionCount: 4, errorCount: 2 }),
    ),
    findInstalls: jest.fn(() =>
      Promise.resolve([[{ installId: INSTALL, activeDays: 2 }], 37]),
    ),
  };
  return {
    repo,
    service: new AppMetricsService(repo as unknown as AppMetricsRepository),
  };
}

const PROFILE: AppInstallProfile = {
  installId: INSTALL,
  firstSeenDay: '2026-12-01',
  lastSeenDay: '2026-12-17',
  dayCount: 9,
  lastUsedAt: new Date('2026-12-17T15:30:00Z'),
  appVersion: '2.3.1',
  platform: 'android',
  osVersion: '14',
};

describe('AppMetricsService install history', () => {
  it('lists users with the same last use as the summary', async () => {
    const { service } = fakeRepository([], [PROFILE]);
    const list = await service.installs(
      { from: SINCE, to: NOW },
      { appVersion: '2.3.1' },
      1,
      20,
    );
    const summary = await service.install(INSTALL, NOW);

    expect(list.total).toBe(37);
    expect(list.data[0]).toEqual({
      installId: INSTALL,
      firstSeenDate: '2026-12-01',
      lastUsedAt: '2026-12-17T15:30:00.000Z',
      // 15:30 UTC는 한국 날짜로 다음 날이다.
      lastUsedDate: '2026-12-18',
      appVersion: '2.3.1',
      platform: 'android',
      osVersion: '14',
      activeDays: 2,
    });
    expect(summary.lastUsedAt).toBe(list.data[0].lastUsedAt);
    expect(summary).toMatchObject({
      activeDays: 9,
      sessionCount: 4,
      errorCount: 2,
    });
  });

  it('shows only the date when the raw events are gone', async () => {
    const { service } = fakeRepository(
      [],
      [
        {
          ...PROFILE,
          firstSeenDay: '2026-08-20',
          lastSeenDay: '2026-09-01',
          lastUsedAt: null,
        },
      ],
    );
    const summary = await service.install(INSTALL, NOW);
    expect(summary.lastUsedAt).toBeNull();
    expect(summary.lastUsedDate).toBe('2026-09-01');
  });

  it('counts the summary over the last 90 days and rejects unknown installs', async () => {
    const { repo, service } = fakeRepository([], []);
    await expect(service.install(INSTALL, NOW)).rejects.toThrow(
      NotFoundException,
    );
    expect(repo.installActivity).toHaveBeenCalledWith(INSTALL, SINCE);
  });

  it('pages the latest events and continues with before', async () => {
    const { repo, service } = fakeRepository(events(250), []);
    const first = await service.installEvents(INSTALL, {}, 100, NOW);
    const second = await service.installEvents(
      INSTALL,
      { before: first.items[99].id },
      100,
      NOW,
    );
    const last = await service.installEvents(
      INSTALL,
      { before: second.items[99].id },
      100,
      NOW,
    );

    expect(first.items.map((e) => e.id).slice(0, 3)).toEqual([1, 2, 3]);
    expect(first).toMatchObject({ hasOlder: true, hasNewer: false });
    expect(second.items[0].id).toBe(101);
    expect(last.items).toHaveLength(50);
    expect(last).toMatchObject({ hasOlder: false, hasNewer: true });
    expect(first.items[4]).toMatchObject({
      type: 'error',
      message: 'boom 5',
    });
    expect(repo.findInstallEvents.mock.calls[0][0].since).toEqual(SINCE);
  });

  it('opens around an error inside the latest page as the latest page', async () => {
    const { service } = fakeRepository(events(250), []);
    const page = await service.installEvents(INSTALL, { around: 95 }, 100, NOW);
    expect(page.items[0].id).toBe(1);
    expect(page).toMatchObject({ anchorId: 95, hasNewer: false });
  });

  it('opens around an older error with ten newer events above it', async () => {
    const { service } = fakeRepository(events(250), []);
    const page = await service.installEvents(
      INSTALL,
      { around: 120 },
      100,
      NOW,
    );
    expect(page.items[0].id).toBe(110);
    expect(page.items[10].id).toBe(120);
    expect(page.items).toHaveLength(100);
    expect(page).toMatchObject({
      anchorId: 120,
      hasNewer: true,
      hasOlder: true,
    });

    const newer = await service.installEvents(
      INSTALL,
      { after: page.items[0].id },
      100,
      NOW,
    );
    expect(newer.items.map((e) => e.id)).toEqual(
      Array.from({ length: 100 }, (_, i) => 10 + i),
    );
    expect(newer).toMatchObject({ hasNewer: true, hasOlder: true });
  });

  it('falls back to the latest page when the around event is gone', async () => {
    const { service } = fakeRepository(events(30), []);
    const page = await service.installEvents(
      INSTALL,
      { around: 999 },
      100,
      NOW,
    );
    expect(page.items).toHaveLength(30);
    expect(page.anchorId).toBeNull();
  });

  it('ends quietly when the before event was deleted, and rejects a missing after', async () => {
    const { service } = fakeRepository(events(5), []);
    await expect(
      service.installEvents(INSTALL, { before: 999 }, 100, NOW),
    ).resolves.toMatchObject({ items: [], hasOlder: false, hasNewer: true });
    await expect(
      service.installEvents(INSTALL, { after: 999 }, 100, NOW),
    ).rejects.toThrow(BadRequestException);
  });
});
