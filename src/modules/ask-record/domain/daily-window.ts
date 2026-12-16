const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 하루 횟수 제한 창. 한국 시간 0시에 바뀐다. */
export function kstDayWindow(now: Date): { start: Date; end: Date } {
  const shifted = now.getTime() + KST_OFFSET_MS;
  const startShifted = shifted - (shifted % DAY_MS);
  const start = new Date(startShifted - KST_OFFSET_MS);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}
