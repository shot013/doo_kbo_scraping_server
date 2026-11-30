import type { AppEventInput } from '../domain/app-event';
import type { AppMetricsRepository } from '../domain/repositories/app-metrics.repository';
import type { AppMetricsCollector } from './app-metrics.collector';
import { AppEventsService } from './app-events.service';

const now = new Date('2026-11-30T08:00:00Z');
function raw(eventId: string) {
  return {
    eventId,
    eventType: 'action',
    name: 'tab_select',
    installId: '11111111-1111-4111-8111-111111111111',
    sessionId: '22222222-2222-4222-8222-222222222222',
    appVersion: '2.0.1',
    platform: 'android',
    occurredAt: '2026-11-30T07:00:00Z',
  };
}
const ID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('AppEventsService', () => {
  function setup(inserted: string[]) {
    const repo = {
      insertEvents: jest
        .fn<Promise<Set<string>>, [AppEventInput[]]>()
        .mockResolvedValue(new Set(inserted)),
    };
    const collector = { record: jest.fn<void, [AppEventInput[]]>() };
    const service = new AppEventsService(
      repo as unknown as AppMetricsRepository,
      collector as unknown as AppMetricsCollector,
    );
    return { repo, collector, service };
  }

  it('stores valid events, reports invalid ones and aggregates only new ids', async () => {
    const { repo, collector, service } = setup([ID_A]);
    const { events, errors } = service.validate(
      [raw(ID_A), raw(ID_B), { eventId: 'x' }, raw(ID_A)],
      now,
    );
    const result = await service.ingest(events, errors);

    expect(repo.insertEvents.mock.calls[0][0]).toHaveLength(3);
    expect(collector.record.mock.calls[0][0].map((e) => e.eventId)).toEqual([
      ID_A,
    ]);
    expect(result).toEqual({
      accepted: 1,
      duplicated: 2,
      rejected: 1,
      errors: [{ index: 2, reason: 'eventId must be a UUID' }],
    });
  });

  it('skips the database when nothing is valid', async () => {
    const { repo, service } = setup([]);
    const { events, errors } = service.validate([{}], now);
    const result = await service.ingest(events, errors);
    expect(repo.insertEvents).not.toHaveBeenCalled();
    expect(result.accepted).toBe(0);
    expect(result.rejected).toBe(1);
  });
});
