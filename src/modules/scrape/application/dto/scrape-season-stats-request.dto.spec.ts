import { parseRequestDelayMs } from './scrape-season-stats-request.dto';

describe('parseRequestDelayMs', () => {
  it('생략하면 undefined를 돌려준다', () => {
    expect(parseRequestDelayMs(undefined)).toBeUndefined();
    expect(parseRequestDelayMs(null)).toBeUndefined();
  });

  it('1초~5분 사이 정수는 그대로 돌려준다', () => {
    expect(parseRequestDelayMs(1_000)).toBe(1_000);
    expect(parseRequestDelayMs(120_000)).toBe(120_000);
    expect(parseRequestDelayMs(300_000)).toBe(300_000);
  });

  it('범위 밖, 정수가 아닌 값, 숫자가 아닌 값은 null을 돌려준다', () => {
    expect(parseRequestDelayMs(999)).toBeNull();
    expect(parseRequestDelayMs(300_001)).toBeNull();
    expect(parseRequestDelayMs(1500.5)).toBeNull();
    expect(parseRequestDelayMs('120000')).toBeNull();
  });
});
