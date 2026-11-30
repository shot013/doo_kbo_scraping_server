import { BadRequestException } from '@nestjs/common';
import {
  parseAdminInterval,
  parseAdminPage,
  parseAdminRange,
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
