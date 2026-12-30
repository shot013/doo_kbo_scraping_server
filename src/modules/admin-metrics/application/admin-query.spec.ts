import { BadRequestException } from '@nestjs/common';
import {
  parseAdminInterval,
  parseAdminLimit,
  parseAdminPage,
  parseAdminRange,
  parseAdminScope,
  parseAskQuestionFilter,
  parseDbQueryId,
  parseDbSortBy,
  parseInstallEventsQuery,
  parseInstallId,
  parseQuestionId,
} from './admin-query';

describe('admin query parsing', () => {
  const now = new Date('2026-11-30T06:00:00Z');

  it('defaults to the last 24 hours', () => {
    expect(parseAdminRange(undefined, undefined, now)).toEqual({
      from: new Date('2026-11-29T06:00:00Z'),
      to: now,
    });
  });

  it('rejects invalid, reversed or too long ranges', () => {
    expect(() => parseAdminRange('yesterday', undefined, now)).toThrow(
      BadRequestException,
    );
    expect(() =>
      parseAdminRange('2026-11-30T07:00:00Z', undefined, now),
    ).toThrow(BadRequestException);
    expect(() =>
      parseAdminRange('2026-01-01T00:00:00Z', undefined, now),
    ).toThrow('range must not exceed 92 days');
  });

  it('picks hour for up to 3 days and day otherwise', () => {
    const short = parseAdminRange('2026-11-27T06:00:00Z', undefined, now);
    const long = parseAdminRange('2026-11-20T00:00:00Z', undefined, now);
    expect(parseAdminInterval(undefined, short)).toBe('hour');
    expect(parseAdminInterval(undefined, long)).toBe('day');
    expect(parseAdminInterval('day', short)).toBe('day');
    expect(() => parseAdminInterval('week', short)).toThrow(
      BadRequestException,
    );
  });

  it('caps the page size at 100', () => {
    expect(parseAdminPage(undefined, undefined)).toEqual({
      page: 1,
      limit: 20,
    });
    expect(parseAdminPage('2', '500')).toEqual({ page: 2, limit: 100 });
    expect(() => parseAdminPage('0', undefined)).toThrow(BadRequestException);
  });
});

describe('admin DB query parsing', () => {
  it('defaults sortBy to totalMs and rejects unknown keys', () => {
    expect(parseDbSortBy(undefined)).toBe('totalMs');
    expect(parseDbSortBy('avgMs')).toBe('avgMs');
    expect(() => parseDbSortBy('query')).toThrow(BadRequestException);
  });

  it('caps the limit at 100 and defaults to 20', () => {
    expect(parseAdminLimit(undefined)).toBe(20);
    expect(parseAdminLimit('500')).toBe(100);
    expect(() => parseAdminLimit('0')).toThrow(BadRequestException);
  });

  it('accepts signed bigint query ids as strings', () => {
    expect(parseDbQueryId(undefined)).toBeUndefined();
    expect(parseDbQueryId('-8812345678901234567')).toBe('-8812345678901234567');
    expect(() => parseDbQueryId('1;DROP')).toThrow(BadRequestException);
  });

  it('defaults scope to app and rejects unknown values', () => {
    expect(parseAdminScope(undefined)).toBe('app');
    expect(parseAdminScope('')).toBe('app');
    expect(parseAdminScope('all')).toBe('all');
    expect(() => parseAdminScope('admin')).toThrow(BadRequestException);
  });
});

describe('admin install history parsing', () => {
  it('accepts UUID install ids in lower case and rejects others', () => {
    expect(parseInstallId('AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA')).toBe(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    );
    expect(() => parseInstallId('3f2a9c1e')).toThrow(BadRequestException);
    expect(() => parseInstallId("' OR 1=1 --")).toThrow(BadRequestException);
  });

  it('defaults and caps the events limit at 100', () => {
    expect(parseInstallEventsQuery({})).toEqual({
      cursor: { before: undefined, after: undefined, around: undefined },
      limit: 100,
    });
    expect(parseInstallEventsQuery({ limit: '500' }).limit).toBe(100);
    expect(parseInstallEventsQuery({ limit: '30' }).limit).toBe(30);
    expect(() => parseInstallEventsQuery({ limit: '0' })).toThrow(
      BadRequestException,
    );
  });

  it('takes one cursor of positive event ids', () => {
    expect(parseInstallEventsQuery({ around: '42' }).cursor.around).toBe(42);
    expect(() => parseInstallEventsQuery({ before: '-1' })).toThrow(
      BadRequestException,
    );
    expect(() => parseInstallEventsQuery({ after: 'x' })).toThrow(
      BadRequestException,
    );
    expect(() => parseInstallEventsQuery({ before: '1', after: '2' })).toThrow(
      BadRequestException,
    );
  });

  it('takes only a UUID as a question id', () => {
    const id = '11111111-1111-4111-8111-11111111111A';
    expect(parseQuestionId('id', id)).toBe(id.toLowerCase());
    expect(() => parseQuestionId('after', '12')).toThrow(
      'after must be a UUID',
    );
  });

  it('defaults the ask question filter to all', () => {
    expect(parseAskQuestionFilter(undefined)).toBe('all');
    expect(parseAskQuestionFilter('ungraded')).toBe('ungraded');
    expect(() => parseAskQuestionFilter('correct')).toThrow(
      BadRequestException,
    );
  });
});
