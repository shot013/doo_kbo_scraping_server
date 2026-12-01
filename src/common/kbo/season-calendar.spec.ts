import {
  parseSeasonYearOverride,
  resolveCurrentSeasonYear,
} from './season-calendar';

describe('resolveCurrentSeasonYear', () => {
  const openers2026 = [{ seasonYear: 2026, firstGameDate: '2026-03-28' }];
  const withNext = [
    ...openers2026,
    { seasonYear: 2027, firstGameDate: '2027-03-27' },
  ];

  it.each(['2026-12-31', '2027-01-01', '2027-03-19'])(
    '%s(개막 7일 전까지)에는 2027 일정이 있어도 2026이다',
    (today) => {
      expect(resolveCurrentSeasonYear(openers2026, today)).toBe(2026);
      expect(resolveCurrentSeasonYear(withNext, today)).toBe(2026);
    },
  );

  it('개막 7일 전부터 새 시즌이다', () => {
    expect(resolveCurrentSeasonYear(withNext, '2027-03-20')).toBe(2027);
    expect(resolveCurrentSeasonYear(withNext, '2027-10-01')).toBe(2027);
  });

  it('일정이 하나도 없으면 KST 오늘의 연도다', () => {
    expect(resolveCurrentSeasonYear([], '2027-01-01')).toBe(2027);
  });
});

describe('parseSeasonYearOverride', () => {
  it('4자리 연도만 받는다', () => {
    expect(parseSeasonYearOverride(' 2026 ')).toBe(2026);
    expect(parseSeasonYearOverride('')).toBeUndefined();
    expect(parseSeasonYearOverride(undefined)).toBeUndefined();
    expect(parseSeasonYearOverride('26')).toBeUndefined();
    expect(parseSeasonYearOverride('2026a')).toBeUndefined();
  });
});
