import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GameService } from '../../game/application/game.service';
import { SeasonService } from './season.service';

function kst(localDateTime: string): Date {
  return new Date(`${localDateTime}:00+09:00`);
}

describe('SeasonService', () => {
  let findSeasonOpeners: jest.Mock;
  let countBetween: jest.Mock<Promise<number>, [string, string]>;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    findSeasonOpeners = jest
      .fn()
      .mockResolvedValue([{ seasonYear: 2026, firstGameDate: '2026-03-28' }]);
    countBetween = jest
      .fn<Promise<number>, [string, string]>()
      .mockResolvedValue(0);
  });

  afterEach(() => jest.restoreAllMocks());

  function build(env: Record<string, string> = {}): SeasonService {
    return new SeasonService(
      { findSeasonOpeners, countBetween } as unknown as GameService,
      new ConfigService(env),
    );
  }

  it.each([
    '2026-12-31T23:59',
    '2027-01-01T00:00',
    '2027-01-01T09:00',
    '2027-01-01T17:00',
  ])('%s KST에도 현재 시즌은 2026이다', async (time) => {
    await expect(build().getCurrentSeasonYear(kst(time))).resolves.toBe(2026);
  });

  it('요청에 시즌이 있으면 그대로 쓴다', async () => {
    await expect(build().resolveSeasonYear(2025)).resolves.toBe(2025);
    expect(findSeasonOpeners).not.toHaveBeenCalled();
  });

  it('CURRENT_SEASON_YEAR가 있으면 일정과 무관하게 그 값을 쓴다', async () => {
    const service = build({ CURRENT_SEASON_YEAR: '2027' });
    await expect(
      service.getCurrentSeasonYear(kst('2027-01-01T09:00')),
    ).resolves.toBe(2027);
    expect(findSeasonOpeners).not.toHaveBeenCalled();
  });

  it('CURRENT_SEASON_YEAR 형식이 틀리면 무시한다', async () => {
    await expect(
      build({ CURRENT_SEASON_YEAR: 'abc' }).getCurrentSeasonYear(
        kst('2027-01-01T09:00'),
      ),
    ).resolves.toBe(2026);
  });

  it('개막일 목록은 10분 동안 다시 읽지 않는다', async () => {
    const service = build();
    await service.getCurrentSeasonYear(kst('2027-01-01T09:00'));
    await service.getCurrentSeasonYear(kst('2027-01-01T09:09'));
    expect(findSeasonOpeners).toHaveBeenCalledTimes(1);
    await service.getCurrentSeasonYear(kst('2027-01-01T09:11'));
    expect(findSeasonOpeners).toHaveBeenCalledTimes(2);
  });

  it('DB 조회가 실패하면 KST 연도로 대신한다', async () => {
    findSeasonOpeners.mockRejectedValue(new Error('db down'));
    await expect(
      build().getCurrentSeasonYear(kst('2027-01-01T00:00')),
    ).resolves.toBe(2027);
  });

  it('시즌 중 판정은 KST 어제~7일 뒤 경기를 센다', async () => {
    countBetween.mockResolvedValue(3);
    await expect(build().isInSeason(kst('2027-01-01T00:30'))).resolves.toBe(
      true,
    );
    expect(countBetween).toHaveBeenCalledWith('2026-12-31', '2027-01-08');
  });
});
