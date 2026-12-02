import { GameService } from '../../game/application/game.service';
import { SeasonService } from '../../game/application/season.service';
import { GameFilter } from '../../game/domain/repositories/game.repository';
import {
  KBO_TRANSACTION_CATEGORY as C,
  PlayerTransaction,
} from '../domain/entities/player-transaction.entity';
import { PlayerTransactionRepository } from '../domain/repositories/player-transaction.repository';
import { PlayerMovementsService } from './player-movements.service';

interface KsGame {
  gameDate: string;
  homeTeamCode: string;
  awayTeamCode: string;
  homeScore: number;
  awayScore: number;
}

/** 4승을 먼저 채우는 한국시리즈 경기 목록. */
function clinchedSeries(lastDate: string): KsGame[] {
  return Array.from({ length: 4 }, (_, i) => ({
    gameDate: i === 3 ? lastDate : `${lastDate.slice(0, 8)}0${i + 1}`,
    homeTeamCode: 'SS',
    awayTeamCode: 'KT',
    homeScore: 1,
    awayScore: 2,
  }));
}

function tx(
  id: number,
  announcedOn: string,
  categoryCode: number,
  teamCode: string,
  playerName: string,
): PlayerTransaction {
  const at = new Date('2026-12-01T00:00:00Z');
  return new PlayerTransaction({
    id,
    announcedOn,
    categoryCode,
    categoryName: '',
    teamCode,
    playerName,
    position: '투수',
    note: '',
    createdAt: at,
    updatedAt: at,
  });
}

describe('PlayerMovementsService.findBySeason', () => {
  let ksBySeason: Map<number, KsGame[]>;
  let findAll: jest.Mock;
  let findBetween: jest.Mock<
    Promise<PlayerTransaction[]>,
    [string, string | null]
  >;
  let service: PlayerMovementsService;
  const lastSavedAt = new Date('2026-12-01T07:00:00Z');

  beforeEach(() => {
    ksBySeason = new Map([
      [2025, clinchedSeries('2025-10-31')],
      [2026, clinchedSeries('2026-11-08')],
    ]);
    findAll = jest.fn((filter: GameFilter) =>
      Promise.resolve({ data: ksBySeason.get(filter.seasonYear ?? 0) ?? [] }),
    );
    findBetween = jest
      .fn<Promise<PlayerTransaction[]>, [string, string | null]>()
      .mockResolvedValue([]);
    const repository: PlayerTransactionRepository = {
      upsertMany: jest.fn(),
      findBetween,
      findLastSavedAt: () => Promise.resolve(lastSavedAt),
    };
    service = new PlayerMovementsService(
      repository,
      { findAll } as unknown as GameService,
      {
        getCurrentSeasonYear: () => Promise.resolve(2026),
      } as unknown as SeasonService,
    );
  });

  it('시즌을 주지 않으면 한국시리즈가 끝난 뒤에는 다음 시즌 대비 기간을 준다', async () => {
    const result = await service.findBySeason(
      undefined,
      {},
      new Date('2026-12-01T03:00:00Z'),
    );

    expect(result).toMatchObject({
      seasonYear: 2027,
      from: '2026-11-09',
      to: null,
      lastScrapedAt: lastSavedAt,
      movements: [],
      total: 0,
      page: 1,
      limit: 1000,
      totalPages: 0,
    });
    expect(findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        seasonYear: 2026,
        series: 'KOREAN_SERIES',
        status: 'FINISHED',
      }),
    );
  });

  it('한국시리즈 마지막 날에는 아직 현재 시즌이다', async () => {
    const result = await service.findBySeason(
      undefined,
      {},
      new Date('2026-11-08T12:00:00Z'),
    );

    expect(result).toMatchObject({
      seasonYear: 2026,
      from: '2025-11-01',
      to: '2026-11-08',
    });
  });

  it('기간 앞의 공시까지 읽어 FA를 판단하고 기간 안의 공시만 내려 준다', async () => {
    findBetween.mockResolvedValue([
      tx(3, '2026-11-30', C.FA_CONTRACT, 'SK', '문승원'),
      tx(2, '2026-11-16', C.FA_ELIGIBLE, 'SK', '문승원'),
      tx(1, '2026-10-01', C.FREE_AGENT_RELEASE, 'LG', '기간밖'),
    ]);

    const result = await service.findBySeason(2027);

    expect(findBetween).toHaveBeenCalledWith('2025-05-08', null);
    expect(result.movements).toEqual([
      expect.objectContaining({ id: '3-stay', direction: 'stay' }),
      expect.objectContaining({ id: '2-fa', type: 'fa_eligible' }),
    ]);
  });

  it('limit을 주면 변환된 항목을 그 쪽만큼 자른다', async () => {
    findBetween.mockResolvedValue([
      tx(2, '2026-11-30', C.FREE_AGENT_RELEASE, 'LG', '가'),
      tx(1, '2026-11-20', C.FREE_AGENT_RELEASE, 'LG', '나'),
    ]);

    const result = await service.findBySeason(2027, { page: 2, limit: 1 });

    expect(result).toMatchObject({
      total: 2,
      page: 2,
      limit: 1,
      totalPages: 2,
      movements: [expect.objectContaining({ id: '1-out' })],
    });
  });
});
