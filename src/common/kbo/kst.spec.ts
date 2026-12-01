import { addDays, firstDayOfNextMonth, toKst, toKstGameDay } from './kst';

describe('KST 날짜', () => {
  it('UTC 시계에서도 1월 1일 00:00 KST부터 새해 날짜다', () => {
    expect(toKst(new Date('2026-12-31T14:59:00Z')).date).toBe('2026-12-31');
    expect(toKst(new Date('2026-12-31T15:00:00Z')).date).toBe('2027-01-01');
  });

  it('경기일은 KST 새벽 6시에 바뀐다', () => {
    expect(toKstGameDay(new Date('2026-10-29T00:30:00+09:00'))).toBe(
      '2026-10-28',
    );
    expect(toKstGameDay(new Date('2026-10-29T05:59:00+09:00'))).toBe(
      '2026-10-28',
    );
    expect(toKstGameDay(new Date('2026-10-29T06:00:00+09:00'))).toBe(
      '2026-10-29',
    );
  });

  it('날짜 더하기와 다음 달 1일은 연도를 넘긴다', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(firstDayOfNextMonth('2026-12-15')).toBe('2027-01-01');
    expect(firstDayOfNextMonth('2027-02-28')).toBe('2027-03-01');
  });
});
