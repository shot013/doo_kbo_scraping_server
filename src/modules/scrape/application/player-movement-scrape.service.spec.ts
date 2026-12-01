import { Logger } from '@nestjs/common';
import { PlayerMovementsService } from '../../player-movements/application/player-movements.service';
import { PlayerTransactionData } from '../../player-movements/domain/entities/player-transaction.entity';
import { ScrapeSourceHealthService } from '../../scrape-source-health/application/scrape-source-health.service';
import { ScrapeStatus } from '../../scrape-source-health/domain/entities/scrape-source-health.entity';
import { PlayerTransactionScraper } from '../infrastructure/scrapers/player-transaction.scraper';
import {
  PLAYER_MOVEMENT_SOURCE_NAME,
  PlayerMovementScrapeService,
  dedupeTransactions,
  resolveTransactionYears,
} from './player-movement-scrape.service';

function item(
  playerName: string,
  overrides: Partial<PlayerTransactionData> = {},
): PlayerTransactionData {
  return {
    announcedOn: '2026-11-20',
    categoryCode: 11,
    categoryName: '트레이드',
    teamCode: 'LT',
    playerName,
    position: '투수',
    note: '키움→롯데',
    ...overrides,
  };
}

describe('resolveTransactionYears', () => {
  it('평소에는 올해(KST), 1월에는 지난해도 받는다', () => {
    expect(resolveTransactionYears(new Date('2026-12-01T03:00:00Z'))).toEqual([
      2026,
    ]);
    expect(resolveTransactionYears(new Date('2026-12-31T16:00:00Z'))).toEqual([
      2026, 2027,
    ]);
    expect(resolveTransactionYears(new Date('2027-02-01T00:00:00Z'))).toEqual([
      2027,
    ]);
  });
});

describe('dedupeTransactions', () => {
  it('날짜·항목·팀·선수·포지션이 같은 줄은 하나로 줄인다', () => {
    const rows = [
      item('가'),
      item('가', { note: '바뀐 비고' }),
      item('가', { position: '포수' }),
    ];

    expect(dedupeTransactions(rows)).toEqual([
      item('가', { note: '바뀐 비고' }),
      item('가', { position: '포수' }),
    ]);
  });
});

describe('PlayerMovementScrapeService.scrape', () => {
  let scrape: jest.Mock<Promise<PlayerTransactionData[]>, [number[]]>;
  let upsertMany: jest.Mock<Promise<void>, [PlayerTransactionData[], Date]>;
  let log: jest.Mock;
  let service: PlayerMovementScrapeService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    scrape = jest.fn<Promise<PlayerTransactionData[]>, [number[]]>();
    upsertMany = jest
      .fn<Promise<void>, [PlayerTransactionData[], Date]>()
      .mockResolvedValue(undefined);
    log = jest.fn().mockResolvedValue(undefined);
    service = new PlayerMovementScrapeService(
      { scrape } as unknown as PlayerTransactionScraper,
      { upsertMany } as unknown as PlayerMovementsService,
      { log } as unknown as ScrapeSourceHealthService,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('받은 줄을 한 번에 저장하고 성공을 기록한다', async () => {
    scrape.mockResolvedValue([item('가'), item('가'), item('나')]);

    const summary = await service.scrape(new Date('2026-12-01T01:00:00Z'));

    expect(scrape).toHaveBeenCalledWith([2026]);
    expect(upsertMany).toHaveBeenCalledTimes(1);
    expect(upsertMany.mock.calls[0][0]).toHaveLength(2);
    expect(summary.itemsScraped).toBe(2);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceName: PLAYER_MOVEMENT_SOURCE_NAME,
        status: ScrapeStatus.SUCCESS,
        itemsScraped: 2,
        errorMessage: null,
      }),
    );
  });

  it('한 번에 저장하지 못하면 줄마다 저장하고 실패한 수를 남긴다', async () => {
    scrape.mockResolvedValue([item('가'), item('나')]);
    upsertMany
      .mockRejectedValueOnce(new Error('batch'))
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('row'));

    const summary = await service.scrape();

    expect(upsertMany).toHaveBeenCalledTimes(3);
    expect(summary.itemsScraped).toBe(1);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        status: ScrapeStatus.SUCCESS,
        itemsScraped: 1,
        errorMessage: '1/2 transactions failed to save (see server logs)',
      }),
    );
  });

  it('수집이 실패하면 저장하지 않고 실패를 기록한 뒤 던진다', async () => {
    scrape.mockRejectedValue(new Error('kbo down'));

    await expect(service.scrape()).rejects.toThrow('kbo down');

    expect(upsertMany).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceName: PLAYER_MOVEMENT_SOURCE_NAME,
        status: ScrapeStatus.FAILURE,
        errorMessage: 'kbo down',
      }),
    );
  });
});
