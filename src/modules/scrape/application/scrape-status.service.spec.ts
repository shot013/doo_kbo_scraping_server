import { Logger } from '@nestjs/common';
import { GameService } from '../../game/application/game.service';
import { SeasonService } from '../../game/application/season.service';
import { GameStatus } from '../../game/domain/entities/game.entity';
import { ScrapeSourceHealthService } from '../../scrape-source-health/application/scrape-source-health.service';
import { ScrapeStatus } from '../../scrape-source-health/domain/entities/scrape-source-health.entity';
import { ScrapeSourceState } from './scrape-status';
import { ScrapeStatusService } from './scrape-status.service';

function kst(localDateTime: string): Date {
  return new Date(`${localDateTime}:00+09:00`);
}

describe('ScrapeStatusService', () => {
  const findFirstRunAt = jest.fn<Promise<Date | null>, [string, Date]>();
  const isInSeason = jest.fn<Promise<boolean>, [Date]>();
  let service: ScrapeStatusService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    findFirstRunAt.mockReset().mockResolvedValue(null);
    isInSeason.mockReset().mockResolvedValue(false);
    const healthService = {
      findLatestBySource: () =>
        Promise.resolve([
          {
            sourceName: 'kbo-team-rank',
            lastRunAt: kst('2026-12-01T17:00'),
            lastStatus: ScrapeStatus.SUCCESS,
            lastSuccessAt: kst('2026-12-01T17:00'),
            consecutiveFailures: 0,
          },
        ]),
      findFirstRunAt,
    };
    const gameService = {
      findAll: () =>
        Promise.resolve({
          data: [
            {
              status: GameStatus.FINISHED,
              scheduledAt: kst('2026-12-01T14:00'),
            },
          ],
        }),
    };
    service = new ScrapeStatusService(
      healthService as unknown as ScrapeSourceHealthService,
      gameService as unknown as GameService,
      { isInSeason } as unknown as SeasonService,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('소스 10개를 모두 보내고, 기록이 없는 소스도 포함한다', async () => {
    const result = await service.getStatus(kst('2026-12-01T18:00'));

    expect(result.inSeason).toBe(false);
    expect(result.items).toHaveLength(10);
    const byName = new Map(result.items.map((item) => [item.sourceName, item]));
    expect(byName.get('kbo-team-rank')?.state).toBe(ScrapeSourceState.OK);
    expect(byName.get('kbo-player-roster')?.lastRunAt).toBeNull();
    expect(byName.get('naver-box-score')?.state).toBe(ScrapeSourceState.IDLE);
    expect(byName.get('naver-box-score-backfill')?.state).toBe(
      ScrapeSourceState.MANUAL,
    );
  });

  it('대상 경기가 있는 소스만 첫 실행 시각을 조회한다', async () => {
    await service.getStatus(kst('2026-12-01T18:00'));

    expect(findFirstRunAt).toHaveBeenCalledTimes(1);
    expect(findFirstRunAt).toHaveBeenCalledWith(
      'naver-play-by-play',
      kst('2026-12-01T14:00'),
    );
  });

  it('시즌 판정에 실패하면 스케줄러처럼 시즌 중으로 본다', async () => {
    isInSeason.mockRejectedValue(new Error('db down'));

    const result = await service.getStatus(kst('2026-12-01T18:00'));

    expect(result.inSeason).toBe(true);
  });
});
