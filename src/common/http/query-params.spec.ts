import { BadRequestException } from '@nestjs/common';
import {
  parseDateQuery,
  parseEnumQuery,
  parsePositiveIntQuery,
} from './query-params';

enum Color {
  RED = 'RED',
  BLUE = 'BLUE',
}

describe('parseEnumQuery', () => {
  it('목록 안의 값은 그대로 반환한다', () => {
    expect(parseEnumQuery('color', 'RED', Color)).toBe(Color.RED);
  });

  it('값이 없거나 빈 문자열이면 undefined다', () => {
    expect(parseEnumQuery('color', undefined, Color)).toBeUndefined();
    expect(parseEnumQuery('color', '', Color)).toBeUndefined();
  });

  it('목록 밖의 값이면 허용 값을 알려 주는 400을 던진다', () => {
    expect(() => parseEnumQuery('color', 'red', Color)).toThrow(
      new BadRequestException('color must be one of: RED, BLUE'),
    );
  });
});

describe('parsePositiveIntQuery', () => {
  it('양의 정수 문자열을 숫자로 바꾼다', () => {
    expect(parsePositiveIntQuery('seasonYear', '2026')).toBe(2026);
  });

  it('값이 없으면 undefined다', () => {
    expect(parsePositiveIntQuery('limit', undefined)).toBeUndefined();
    expect(parsePositiveIntQuery('limit', '')).toBeUndefined();
  });

  it.each(['abc', '2026.5', '-1', '0', '1e3'])('%s는 400이다', (value) => {
    expect(() => parsePositiveIntQuery('limit', value)).toThrow(
      new BadRequestException('limit must be a positive integer'),
    );
  });
});

describe('parseDateQuery', () => {
  it('실제로 있는 YYYY-MM-DD는 그대로 반환한다', () => {
    expect(parseDateQuery('date', '2026-11-26')).toBe('2026-11-26');
    expect(parseDateQuery('date', '2028-02-29')).toBe('2028-02-29');
  });

  it('값이 없으면 undefined다', () => {
    expect(parseDateQuery('date', undefined)).toBeUndefined();
  });

  it.each(['abc', '2026-13-01', '2026-02-30', '2026-1-5', '20261126'])(
    '%s는 400이다',
    (value) => {
      expect(() => parseDateQuery('date', value)).toThrow(
        new BadRequestException('date must be a valid date (YYYY-MM-DD)'),
      );
    },
  );
});
