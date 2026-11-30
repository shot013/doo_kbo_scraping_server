import type { AppEventInput } from '../domain/app-event';
import type {
  AppDailyInstall,
  AppEventBucket,
  AppMetricsRepository,
} from '../domain/repositories/app-metrics.repository';
import { AppMetricsCollector } from './app-metrics.collector';

function repoMock() {
  return {
    upsertBuckets: jest
      .fn<Promise<void>, [AppEventBucket[]]>()
      .mockResolvedValue(undefined),
    insertDailyInstalls: jest
      .fn<Promise<void>, [AppDailyInstall[]]>()
      .mockResolvedValue(undefined),
  };
}

const base: AppEventInput = {
  eventId: 'e1',
  eventType: 'screen',
  name: '/home',
  route: '/home',
  previousRoute: null,
  params: null,
  installId: 'i1',
  sessionId: 's1',
  appVersion: '2.0.1',
  platform: 'android',
  osVersion: '14',
  occurredAt: new Date('2026-11-30T06:10:00Z'),
};

describe('AppMetricsCollector', () => {
  it('sums events of the same hour and key', async () => {
    const repo = repoMock();
    const collector = new AppMetricsCollector(
      repo as unknown as AppMetricsRepository,
    );
    collector.record([
      base,
      { ...base, occurredAt: new Date('2026-11-30T06:59:59Z') },
      { ...base, occurredAt: new Date('2026-11-30T07:00:00Z') },
      { ...base, previousRoute: '/records' },
    ]);
    await collector.flush();

    const buckets = repo.upsertBuckets.mock.calls[0][0];
    expect(buckets).toHaveLength(3);
    expect(
      buckets.find(
        (b) =>
          b.previousRoute === '' &&
          b.bucketStart.toISOString() === '2026-11-30T06:00:00.000Z',
      ),
    ).toMatchObject({ eventCount: 2, route: '/home' });
  });

  it('keeps previous route only for screen events and uses empty strings', async () => {
    const repo = repoMock();
    const collector = new AppMetricsCollector(
      repo as unknown as AppMetricsRepository,
    );
    collector.record([
      {
        ...base,
        eventType: 'action',
        name: 'tab_select',
        previousRoute: '/x',
      },
      { ...base, eventType: 'start', name: 'app_start', route: null },
    ]);
    await collector.flush();

    const buckets = repo.upsertBuckets.mock.calls[0][0];
    expect(buckets.map((b) => [b.name, b.route, b.previousRoute])).toEqual([
      ['tab_select', '/home', ''],
      ['app_start', '', ''],
    ]);
  });

  it('records one install per Korean day', async () => {
    const repo = repoMock();
    const collector = new AppMetricsCollector(
      repo as unknown as AppMetricsRepository,
    );
    collector.record([
      { ...base, occurredAt: new Date('2026-11-30T14:00:00Z') },
      {
        ...base,
        appVersion: '2.0.2',
        occurredAt: new Date('2026-11-30T14:30:00Z'),
      },
      { ...base, occurredAt: new Date('2026-11-30T15:00:00Z') },
    ]);
    await collector.flush();

    expect(repo.insertDailyInstalls.mock.calls[0][0]).toEqual([
      expect.objectContaining({ day: '2026-11-30', appVersion: '2.0.1' }),
      expect.objectContaining({ day: '2026-12-01' }),
    ]);
  });

  it('drops the batch and empties memory when the database fails', async () => {
    const repo = repoMock();
    repo.upsertBuckets.mockRejectedValueOnce(new Error('db down'));
    const collector = new AppMetricsCollector(
      repo as unknown as AppMetricsRepository,
    );
    collector.record([base]);
    await collector.flush();
    await collector.flush();
    expect(repo.upsertBuckets).toHaveBeenCalledTimes(1);
  });
});
