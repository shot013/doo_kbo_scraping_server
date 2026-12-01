/** 한국은 서머타임이 없어 KST는 항상 UTC+9다. */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * 경기일이 바뀌는 KST 시각. 저녁 경기가 자정을 넘겨 끝나므로 새벽 회차(0~1시)는 전날 경기를 본다.
 * 가장 이른 크론(09시 프리뷰)보다 앞이어야 한다.
 */
const GAME_DAY_CUTOFF_HOUR = 6;

/** 서버 타임존과 무관하게 KST 기준 날짜("YYYY-MM-DD")와 시·분을 구한다. */
export function toKst(date: Date): {
  date: string;
  hour: number;
  minute: number;
} {
  const shifted = new Date(date.getTime() + KST_OFFSET_MS);
  return {
    date: shifted.toISOString().slice(0, 10),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

/** KST 새벽 6시에 바뀌는 경기일("YYYY-MM-DD"). 0~5시는 전날 경기일이다. */
export function toKstGameDay(date: Date): string {
  return toKst(new Date(date.getTime() - GAME_DAY_CUTOFF_HOUR * 60 * 60 * 1000))
    .date;
}

/** "YYYY-MM-DD"에 days일을 더한다 (음수면 뺀다). */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** "YYYY-MM-DD"가 속한 다음 달의 1일. */
export function firstDayOfNextMonth(date: string): string {
  const [year, month] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}
