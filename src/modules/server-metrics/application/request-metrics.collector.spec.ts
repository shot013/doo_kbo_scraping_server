import {
  histogramPercentile,
  latencyBucketIndex,
} from '../domain/latency-histogram';
import type {
  RequestMetricBucket,
  ServerMetricsRepository,
} from '../domain/repositories/server-metrics.repository';
import {
  RecordedRequest,
  RequestMetricsCollector,
} from './request-metrics.collector';

function repoMock() {
  return {
    upsertBuckets: jest
      .fn<Promise<void>, [RequestMetricBucket[]]>()
      .mockResolvedValue(undefined),
    insertErrors: jest.fn().mockResolvedValue(undefined),
  };
}

const base: RecordedRequest = {
  method: 'GET',
  route: '/games/:id',
  path: '/games/1',
  statusCode: 200,
  via: 'direct',
  durationMs: 30,
  message: null,
  at: new Date('2026-11-30T06:03:10Z'),
};

describe('RequestMetricsCollector', () => {
  it('sums requests of the same 5-minute bucket and key', async () => {
    const repo = repoMock();
    const collector = new RequestMetricsCollector(
      repo as unknown as ServerMetricsRepository,
    );
    collector.record(base);
    collector.record({
      ...base,
      durationMs: 300,
      at: new Date('2026-11-30T06:04:59Z'),
    });
    collector.record({ ...base, at: new Date('2026-11-30T06:05:00Z') });
    collector.record({ ...base, via: 'cloudfront' });

    await collector.flush();

    const buckets = repo.upsertBuckets.mock.calls[0][0];
    expect(buckets).toHaveLength(3);
    const first = buckets.find(
      (b) =>
        b.via === 'direct' &&
        b.bucketStart.toISOString() === '2026-11-30T06:00:00.000Z',
    );
    expect(first).toMatchObject({
      requestCount: 2,
      totalDurationMs: 330,
      maxDurationMs: 300,
    });
    expect(repo.insertErrors).toHaveBeenCalledWith([]);
  });

  it('keeps 5xx originals with the error message and empties the buffer', async () => {
    const repo = repoMock();
    const collector = new RequestMetricsCollector(
      repo as unknown as ServerMetricsRepository,
    );
    collector.record({ ...base, statusCode: 500, message: 'Error: boom' });
    await collector.flush();
    expect(repo.insertErrors).toHaveBeenCalledWith([
      expect.objectContaining({ statusCode: 500, message: 'Error: boom' }),
    ]);

    await collector.flush();
    expect(repo.upsertBuckets).toHaveBeenCalledTimes(1);
  });

  it('drops the batch when the DB write fails instead of growing memory', async () => {
    const repo = repoMock();
    repo.upsertBuckets.mockRejectedValueOnce(new Error('db down'));
    const collector = new RequestMetricsCollector(
      repo as unknown as ServerMetricsRepository,
    );
    collector.record(base);
    await expect(collector.flush()).resolves.toBeUndefined();
    await collector.flush();
    expect(repo.upsertBuckets).toHaveBeenCalledTimes(1);
  });
});

describe('latency histogram', () => {
  it('places durations in bounded buckets', () => {
    expect(latencyBucketIndex(0)).toBe(0);
    expect(latencyBucketIndex(5)).toBe(0);
    expect(latencyBucketIndex(6)).toBe(1);
    expect(latencyBucketIndex(20000)).toBe(11);
  });

  it('estimates percentiles from bucket upper bounds capped by max', () => {
    const hist = [0, 0, 0, 90, 0, 0, 10, 0, 0, 0, 0, 0];
    expect(histogramPercentile(hist, 0.5, 400)).toBe(50);
    expect(histogramPercentile(hist, 0.95, 400)).toBe(400);
    expect(
      histogramPercentile(new Array<number>(12).fill(0), 0.95, null),
    ).toBeNull();
  });
});
