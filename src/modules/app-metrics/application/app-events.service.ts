import { Inject, Injectable } from '@nestjs/common';
import { AppEventInput, parseAppEvent } from '../domain/app-event';
import { APP_METRICS_REPOSITORY } from '../domain/repositories/app-metrics.repository';
import type { AppMetricsRepository } from '../domain/repositories/app-metrics.repository';
import { AppMetricsCollector } from './app-metrics.collector';

export interface AppEventIngestResult {
  accepted: number;
  duplicated: number;
  rejected: number;
  errors: { index: number; reason: string }[];
}

const MAX_REPORTED_ERRORS = 10;

@Injectable()
export class AppEventsService {
  constructor(
    @Inject(APP_METRICS_REPOSITORY)
    private readonly repository: AppMetricsRepository,
    private readonly collector: AppMetricsCollector,
  ) {}

  /** 이벤트별로 형식을 걸러 유효한 것만 반환한다. */
  validate(
    items: unknown[],
    now: Date = new Date(),
  ): { events: AppEventInput[]; errors: { index: number; reason: string }[] } {
    const events: AppEventInput[] = [];
    const errors: { index: number; reason: string }[] = [];
    items.forEach((item, index) => {
      const result = parseAppEvent(item, now);
      if (result.ok) events.push(result.event);
      else errors.push({ index, reason: result.reason });
    });
    return { events, errors };
  }

  /** 처음 받은 이벤트만 저장·집계한다. 재전송된 eventId는 duplicated로 센다. */
  async ingest(
    events: AppEventInput[],
    errors: { index: number; reason: string }[],
  ): Promise<AppEventIngestResult> {
    const inserted =
      events.length > 0
        ? await this.repository.insertEvents(events)
        : new Set<string>();
    const fresh = events.filter((e) => inserted.has(e.eventId));
    // 같은 묶음 안에서 eventId가 겹치면 첫 번째만 센다.
    const seen = new Set<string>();
    const unique = fresh.filter((e) => {
      if (seen.has(e.eventId)) return false;
      seen.add(e.eventId);
      return true;
    });
    this.collector.record(unique);
    return {
      accepted: unique.length,
      duplicated: events.length - unique.length,
      rejected: errors.length,
      errors: errors.slice(0, MAX_REPORTED_ERRORS),
    };
  }
}
