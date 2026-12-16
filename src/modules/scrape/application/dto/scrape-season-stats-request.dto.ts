import { ScrapeRequestDto } from './scrape-request.dto';

/** 수동 시즌 기록 수집에서 KBO 요청 사이 쉬는 시간의 범위(1초~5분). 크론은 늘 1초다. */
export const MIN_REQUEST_DELAY_MS = 1_000;
export const MAX_REQUEST_DELAY_MS = 300_000;

export class ScrapeSeasonStatsRequestDto extends ScrapeRequestDto {
  /** KBO 요청 사이 쉬는 시간(ms). 생략하면 1초. */
  requestDelayMs?: number;
}

/**
 * 생략은 undefined, 범위 안의 정수는 그 값, 그 밖은 null(잘못된 값)을 돌려준다.
 */
export function parseRequestDelayMs(value: unknown): number | undefined | null {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < MIN_REQUEST_DELAY_MS ||
    value > MAX_REQUEST_DELAY_MS
  ) {
    return null;
  }
  return value;
}
