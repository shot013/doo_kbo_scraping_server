import type { DbQueryAggregate } from '../domain/repositories/db-metrics.repository';
import { DbMetricsCollector, previousHourStart } from './db-metrics.collector';
import { DbMetricsRetention } from './db-metrics.retention';
import { DbMetricsService } from './db-metrics.service';

function repoMock() {
  return {
    isEnabled: jest.fn().mockResolvedValue(true),
    readAndResetStats: jest.fn().mockResolvedValue([]),
    saveHour: jest.fn().mockResolvedValue(undefined),
    aggregateByQuery: jest.fn<Promise<DbQueryAggregate[]>, []>(),
    aggregateByTime: jest.fn<Promise<DbQueryAggregate[]>, []>(),
    rollUpToDaily: jest.fn().mockResolvedValue(0),
  };
}

const range = {
  from: new Date('2026-11-29T00:00:00Z'),
  to: new Date('2026-11-30T00:00:00Z'),
};

describe('DbMetricsCollector', () => {
  it('maps the run time to the hour that just ended', () => {
    expect(previousHourStart(new Date('2026-11-30T06:00:00Z'))).toEqual(
      new Date('2026-11-30T05:00:00Z'),
    );
    expect(previousHourStart(new Date('2026-11-30T06:00:07.500Z'))).toEqual(
      new Date('2026-11-30T05:00:00Z'),
    );
  });

  it('reads, resets and saves the stats as the previous hour', async () => {
    const repo = repoMock();
    const stat = {
      queryId: '-42',
      query: 'SELECT $1',
      calls: 3,
      totalMs: 1.5,
      maxMs: 1,
      rows: 3,
    };
    repo.readAndResetStats.mockResolvedValue([stat]);
    const collector = new DbMetricsCollector(repo);

    await collector.collect(new Date('2026-11-30T06:00:01Z'));

    expect(repo.saveHour).toHaveBeenCalledWith(
      new Date('2026-11-30T05:00:00Z'),
      [stat],
    );
  });

  it('skips quietly when pg_stat_statements is not loaded', async () => {
    const repo = repoMock();
    repo.isEnabled.mockResolvedValue(false);
    const collector = new DbMetricsCollector(repo);

    await collector.collect();

    expect(repo.readAndResetStats).not.toHaveBeenCalled();
    expect(repo.saveHour).not.toHaveBeenCalled();
  });

  it('does not throw when the DB fails', async () => {
    const repo = repoMock();
    repo.readAndResetStats.mockRejectedValue(new Error('db down'));
    const collector = new DbMetricsCollector(repo);
    await expect(collector.collect()).resolves.toBeUndefined();
  });
});

describe('DbMetricsRetention', () => {
  it('rolls up hourly rows older than 30 days', async () => {
    const repo = repoMock();
    await new DbMetricsRetention(repo).run(new Date('2026-11-30T19:40:00Z'));
    expect(repo.rollUpToDaily).toHaveBeenCalledWith(
      new Date('2026-10-31T19:40:00Z'),
    );
  });
});

describe('DbMetricsService', () => {
  const rows: DbQueryAggregate[] = [
    { queryId: '1', query: 'SELECT a', calls: 100, totalMs: 50, maxMs: 4 },
    { queryId: '2', query: 'SELECT b', calls: 2, totalMs: 150, maxMs: 120.456 },
    { queryId: '3', query: 'SELECT c', calls: 10, totalMs: 0, maxMs: null },
  ];

  function service(data: DbQueryAggregate[] = rows) {
    const repo = repoMock();
    repo.aggregateByQuery.mockResolvedValue(data);
    return {
      repo,
      service: new DbMetricsService(repo),
    };
  }

  it('totals every query and sorts by total time with a share', async () => {
    const { totals, items } = await service().service.queries(
      range,
      'totalMs',
      20,
    );
    expect(totals).toEqual({
      queryCount: 3,
      calls: 112,
      avgMs: 1.79,
      maxMs: 120.46,
      totalMs: 200,
    });
    expect(items.map((i) => i.queryId)).toEqual(['2', '1', '3']);
    expect(items[0]).toEqual({
      queryId: '2',
      query: 'SELECT b',
      calls: 2,
      avgMs: 75,
      maxMs: 120.46,
      totalMs: 150,
      share: 0.75,
    });
    expect(items[2].maxMs).toBeNull();
  });

  it('sorts by the chosen key, puts nulls last and applies the limit to items only', async () => {
    const { totals, items } = await service().service.queries(
      range,
      'maxMs',
      2,
    );
    expect(items.map((i) => i.queryId)).toEqual(['2', '1']);
    expect(totals.queryCount).toBe(3);

    const byCalls = await service().service.queries(range, 'calls', 20);
    expect(byCalls.items.map((i) => i.queryId)).toEqual(['1', '3', '2']);
  });

  it('returns nulls when there is no data', async () => {
    const { totals, items } = await service([]).service.queries(
      range,
      'totalMs',
      20,
    );
    expect(totals).toEqual({
      queryCount: 0,
      calls: 0,
      avgMs: null,
      maxMs: null,
      totalMs: 0,
    });
    expect(items).toEqual([]);
    expect(await service([]).service.overview(range)).toEqual({
      calls: 0,
      avgMs: null,
      slowestQuery: null,
    });
  });

  it('summarizes the overview with the query of the highest max time', async () => {
    expect(await service().service.overview(range)).toEqual({
      calls: 112,
      avgMs: 1.79,
      slowestQuery: { queryId: '2', query: 'SELECT b', maxMs: 120.46 },
    });
  });

  it('builds a timeseries ordered by time', async () => {
    const { repo, service: s } = service();
    repo.aggregateByTime.mockResolvedValue([
      {
        time: new Date('2026-11-29T02:00:00Z'),
        calls: 0,
        totalMs: 0,
        maxMs: null,
      },
      {
        time: new Date('2026-11-29T01:00:00Z'),
        calls: 4,
        totalMs: 10,
        maxMs: 6,
      },
    ]);
    expect(await s.timeseries(range, 'hour', '7')).toEqual([
      {
        time: '2026-11-29T01:00:00.000Z',
        calls: 4,
        avgMs: 2.5,
        maxMs: 6,
        totalMs: 10,
      },
      {
        time: '2026-11-29T02:00:00.000Z',
        calls: 0,
        avgMs: null,
        maxMs: null,
        totalMs: 0,
      },
    ]);
    expect(repo.aggregateByTime).toHaveBeenCalledWith(range, 'hour', '7');
  });
});
