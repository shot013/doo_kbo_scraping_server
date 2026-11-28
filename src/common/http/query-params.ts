import { BadRequestException } from '@nestjs/common';

/*
 * 쿼리 문자열을 값으로 바꾼다. 비어 있으면 undefined(필터·기본값 사용), 형식이 틀리면 400.
 * 그대로 넘기면 Postgres 캐스트 오류나 NaN 조건으로 500이 나므로 컨트롤러에서 먼저 거른다.
 */

export function parseEnumQuery<T extends string>(
  name: string,
  value: string | undefined,
  enumObject: Record<string, T>,
): T | undefined {
  if (value === undefined || value === '') return undefined;
  const allowed = Object.values(enumObject);
  if ((allowed as string[]).includes(value)) return value as T;
  throw new BadRequestException(
    `${name} must be one of: ${allowed.join(', ')}`,
  );
}

/** 양의 정수만 받는다 (시즌 연도, 개수 제한). */
export function parsePositiveIntQuery(
  name: string,
  value: string | undefined,
): number | undefined {
  if (value === undefined || value === '') return undefined;
  if (/^\d+$/.test(value) && Number(value) > 0) return Number(value);
  throw new BadRequestException(`${name} must be a positive integer`);
}

/** 실제로 있는 날짜의 `YYYY-MM-DD`만 받는다. */
export function parseDateQuery(
  name: string,
  value: string | undefined,
): string | undefined {
  if (value === undefined || value === '') return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) {
    const [year, month, day] = match.slice(1).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    ) {
      return value;
    }
  }
  throw new BadRequestException(`${name} must be a valid date (YYYY-MM-DD)`);
}
