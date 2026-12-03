import { Logger } from '@nestjs/common';
import { GameService } from '../../game/application/game.service';
import {
  Game,
  GameSeries,
  GameStatus,
} from '../../game/domain/entities/game.entity';
import { GameFilter } from '../../game/domain/repositories/game.repository';
import { SeasonService } from '../../game/application/season.service';
import { PlayerMovementScrapeService } from './player-movement-scrape.service';
import { ScrapeScheduler } from './scrape.scheduler';
import { ScrapeService } from './scrape.service';

function kst(localDateTime: string): Date {
  return new Date(`${localDateTime}:00+09:00`);
}

function makeGame(scheduledAtKst: string, status: GameStatus): Game {
  const scheduledAt = kst(scheduledAtKst);
  return new Game({
    id: `game-${scheduledAtKst}`,
    seasonYear: 2026,
    gameDate: scheduledAtKst.slice(0, 10),
    scheduledAt,
    stadium: null,
    homeTeamCode: 'KT',
    homeTeamName: 'kt wiz',
    awayTeamCode: 'SS',
    awayTeamName: '삼성 라이온즈',
    homeScore: null,
    awayScore: null,
    homeStarterPitcher: null,
    awayStarterPitcher: null,
    currentInning: null,
    status,
    series: GameSeries.KOREAN_SERIES,
    seriesGameNumber: 1,
    sourceUrl: null,
    createdAt: scheduledAt,
    updatedAt: scheduledAt,
  });
}

type ScrapeGamesArgs = [number, string | undefined, { allowEmpty?: boolean }];
const IN_SEASON = { allowEmpty: false };
const OFF_SEASON = { allowEmpty: true };

function seasonServiceStub(state: {
  inSeason: boolean;
  seasonYear?: number;
}): SeasonService {
  return {
    isInSeason: () => Promise.resolve(state.inSeason),
    getCurrentSeasonYear: () => Promise.resolve(state.seasonYear ?? 2026),
  } as unknown as SeasonService;
}

describe('ScrapeScheduler.scrapeGames', () => {
  let games: Game[];
  let season: { inSeason: boolean };
  let scrapeGames: jest.Mock<Promise<unknown>, ScrapeGamesArgs>;
  let warn: jest.SpyInstance;
  let scheduler: ScrapeScheduler;

  beforeEach(() => {
    jest.useFakeTimers();
    warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    games = [];
    season = { inSeason: true };
    scrapeGames = jest
      .fn<Promise<unknown>, ScrapeGamesArgs>()
      .mockResolvedValue({ itemsScraped: 1 });
    const gameService = {
      findAll: (filter: GameFilter) =>
        Promise.resolve({
          data: games.filter((game) => game.gameDate === filter.gameDate),
        }),
    };
    scheduler = new ScrapeScheduler(
      { scrapeGames } as unknown as ScrapeService,
      gameService as unknown as GameService,
      seasonServiceStub(season),
      {} as unknown as PlayerMovementScrapeService,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  async function runAt(time: string): Promise<void> {
    jest.setSystemTime(kst(time));
    await scheduler.scrapeGames();
  }

  it('경기 시간대도 매시 정각도 아니면 스크랩하지 않는다', async () => {
    games = [makeGame('2026-11-04T18:30', GameStatus.SCHEDULED)];

    await runAt('2026-11-04T16:00');

    expect(scrapeGames).not.toHaveBeenCalled();
  });

  it('경기가 없는 날에도 17시~다음날 1시 정각에는 기존처럼 이번 달을 스크랩한다', async () => {
    await runAt('2026-11-05T17:00');

    expect(scrapeGames).toHaveBeenCalledTimes(1);
    expect(scrapeGames).toHaveBeenCalledWith(2026, '11', IN_SEASON);
  });

  it('저녁 회차가 아니어도 경기 시간대에는 매시 정각에 스크랩한다 (14시 낮 경기 포함)', async () => {
    games = [makeGame('2026-11-07T14:00', GameStatus.SCHEDULED)];

    await runAt('2026-11-07T13:00');
    await runAt('2026-11-07T14:00');
    await runAt('2026-11-07T15:00');

    expect(scrapeGames).toHaveBeenCalledTimes(2);
    expect(scrapeGames).toHaveBeenCalledWith(2026, '11', IN_SEASON);
  });

  it('경기가 FINISHED가 되면 경기 시간대 스크랩을 멈춘다', async () => {
    games = [makeGame('2026-11-07T14:00', GameStatus.FINISHED)];

    await runAt('2026-11-07T16:00');

    expect(scrapeGames).not.toHaveBeenCalled();
  });

  it('정각과 경기 시간대가 겹쳐도 같은 달은 한 번만 스크랩한다', async () => {
    games = [makeGame('2026-11-04T18:30', GameStatus.IN_PROGRESS)];

    await runAt('2026-11-04T19:00');

    expect(scrapeGames).toHaveBeenCalledTimes(1);
  });

  it('자정을 넘겨 진행 중인 월말 경기는 그 경기가 속한 달을 스크랩한다', async () => {
    games = [makeGame('2026-10-31T18:30', GameStatus.IN_PROGRESS)];

    // 00시 정각: 이번 달(11월) + 경기 시간대인 전날 경기의 달(10월)
    await runAt('2026-11-01T00:00');
    expect(scrapeGames.mock.calls).toEqual([
      [2026, '11', IN_SEASON],
      [2026, '10', IN_SEASON],
    ]);

    // 시작 후 6시간(00:30)이 지나면 FINISHED가 아니어도 더 폴링하지 않아, 01시에는 이번 달만 남는다.
    scrapeGames.mockClear();
    await runAt('2026-11-01T01:00');
    expect(scrapeGames.mock.calls).toEqual([[2026, '11', IN_SEASON]]);
  });

  it('비시즌에는 17시에만 이번 달과 다음 달, 다음 시즌 3·4월을 0건 허용으로 스크랩한다', async () => {
    season.inSeason = false;

    await runAt('2026-12-31T17:00');
    expect(scrapeGames.mock.calls).toEqual([
      [2026, '12', OFF_SEASON],
      [2027, '01', OFF_SEASON],
      [2027, '03', OFF_SEASON],
      [2027, '04', OFF_SEASON],
    ]);

    scrapeGames.mockClear();
    await runAt('2026-12-31T18:00');
    await runAt('2027-01-01T00:00');
    await runAt('2027-01-01T01:00');
    expect(scrapeGames).not.toHaveBeenCalled();
  });

  it('비시즌 17시 확인에 경기 시간대 달이 겹치면 0건을 실패로 남긴다', async () => {
    season.inSeason = false;
    games = [makeGame('2027-03-28T17:00', GameStatus.SCHEDULED)];

    await runAt('2027-03-28T17:00');

    expect(scrapeGames.mock.calls).toEqual([
      [2027, '03', IN_SEASON],
      [2027, '04', OFF_SEASON],
    ]);
  });

  it('다음 시즌 개막 달이 이번 달·다음 달과 겹치면 한 번만 받는다', async () => {
    season.inSeason = false;

    await runAt('2027-02-10T17:00');

    expect(scrapeGames.mock.calls).toEqual([
      [2027, '02', OFF_SEASON],
      [2027, '03', OFF_SEASON],
      [2027, '04', OFF_SEASON],
    ]);
  });

  it('이전 실행이 끝나지 않았으면 이번 회차는 건너뛴다', async () => {
    let finishFirst: () => void = () => undefined;
    let markStarted: () => void = () => undefined;
    const firstStarted = new Promise<void>(
      (resolve) => (markStarted = resolve),
    );
    scrapeGames.mockImplementationOnce(() => {
      markStarted();
      return new Promise((resolve) => (finishFirst = () => resolve({})));
    });
    jest.setSystemTime(kst('2026-11-04T19:00'));

    const first = scheduler.scrapeGames();
    await firstStarted;
    await scheduler.scrapeGames();
    finishFirst();
    await first;

    expect(scrapeGames).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      'previous games scrape is still running, skipping this run',
    );
  });
});

describe('ScrapeScheduler 박스스코어·문자중계 회차', () => {
  const games = [
    makeGame('2026-10-28T14:00', GameStatus.FINISHED),
    makeGame('2026-10-28T18:30', GameStatus.IN_PROGRESS),
    makeGame('2026-10-28T18:31', GameStatus.SCHEDULED),
  ];
  let scrapeGameStats: jest.Mock<Promise<unknown>, [string]>;
  let scrapePlayByPlay: jest.Mock<Promise<unknown>, [string]>;
  let scheduler: ScrapeScheduler;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(kst('2026-10-28T20:00'));
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    scrapeGameStats = jest
      .fn<Promise<unknown>, [string]>()
      .mockResolvedValue({});
    scrapePlayByPlay = jest
      .fn<Promise<unknown>, [string]>()
      .mockResolvedValue({});
    scheduler = new ScrapeScheduler(
      { scrapeGameStats, scrapePlayByPlay } as unknown as ScrapeService,
      {
        findAll: (filter: GameFilter) =>
          Promise.resolve({
            data: games.filter((game) => game.gameDate === filter.gameDate),
          }),
      } as unknown as GameService,
      seasonServiceStub({ inSeason: true }),
      {} as unknown as PlayerMovementScrapeService,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('박스스코어 회차는 진행 중인 경기만 받는다 (종료 경기는 문자중계 회차가 함께 저장)', async () => {
    await scheduler.scrapeGameStats();

    expect(scrapeGameStats.mock.calls).toEqual([['game-2026-10-28T18:30']]);
  });

  it('문자중계 회차는 종료된 경기만 받는다', async () => {
    await scheduler.scrapePlayByPlay();

    expect(scrapePlayByPlay.mock.calls).toEqual([['game-2026-10-28T14:00']]);
  });
});

describe('ScrapeScheduler 경기일 (KST)', () => {
  const games = [makeGame('2026-10-28T18:30', GameStatus.FINISHED)];
  let scrapePlayByPlay: jest.Mock<Promise<unknown>, [string]>;
  let scheduler: ScrapeScheduler;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    scrapePlayByPlay = jest
      .fn<Promise<unknown>, [string]>()
      .mockResolvedValue({});
    scheduler = new ScrapeScheduler(
      { scrapePlayByPlay } as unknown as ScrapeService,
      {
        findAll: (filter: GameFilter) =>
          Promise.resolve({
            data: games.filter((game) => game.gameDate === filter.gameDate),
          }),
      } as unknown as GameService,
      seasonServiceStub({ inSeason: true }),
      {} as unknown as PlayerMovementScrapeService,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each(['2026-10-28T23:00', '2026-10-29T00:00', '2026-10-29T01:00'])(
    '%s KST 회차는 10월 28일 경기를 본다 (자정 넘긴 회차는 전날 경기일)',
    async (time) => {
      jest.setSystemTime(kst(time));
      await scheduler.scrapePlayByPlay();
      expect(scrapePlayByPlay.mock.calls).toEqual([['game-2026-10-28T18:30']]);
    },
  );
});

describe('ScrapeScheduler 순위·시즌 기록 회차', () => {
  let scrapeStandings: jest.Mock<Promise<unknown>, [number]>;
  let scrapeSeasonStats: jest.Mock<Promise<unknown>, [number]>;
  let season: { inSeason: boolean; seasonYear: number };
  let scheduler: ScrapeScheduler;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    scrapeStandings = jest
      .fn<Promise<unknown>, [number]>()
      .mockResolvedValue({});
    scrapeSeasonStats = jest
      .fn<Promise<unknown>, [number]>()
      .mockResolvedValue({});
    season = { inSeason: false, seasonYear: 2026 };
    scheduler = new ScrapeScheduler(
      { scrapeStandings, scrapeSeasonStats } as unknown as ScrapeService,
      {} as unknown as GameService,
      seasonServiceStub(season),
      {} as unknown as PlayerMovementScrapeService,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  async function runAt(time: string): Promise<void> {
    jest.setSystemTime(kst(time));
    await scheduler.scrapeStandings();
    await scheduler.scrapeSeasonStats();
  }

  it('비시즌에는 17시에만 현재 시즌으로 받는다 (새해 첫날에도 2026)', async () => {
    await runAt('2027-01-01T17:00');
    await runAt('2027-01-01T18:00');
    await runAt('2027-01-02T00:00');

    expect(scrapeStandings.mock.calls).toEqual([[2026]]);
    expect(scrapeSeasonStats.mock.calls).toEqual([[2026]]);
  });

  it('시즌 판정이 실패하면 시즌 중처럼 저녁 회차마다 받는다', async () => {
    scheduler = new ScrapeScheduler(
      { scrapeStandings, scrapeSeasonStats } as unknown as ScrapeService,
      {} as unknown as GameService,
      {
        isInSeason: () => Promise.reject(new Error('db down')),
        getCurrentSeasonYear: () => Promise.resolve(2026),
      } as unknown as SeasonService,
      {} as unknown as PlayerMovementScrapeService,
    );

    await runAt('2026-12-01T18:00');

    expect(scrapeStandings.mock.calls).toEqual([[2026]]);
    expect(scrapeSeasonStats.mock.calls).toEqual([[2026]]);
  });

  it('시즌 중에는 저녁 회차마다 받는다', async () => {
    season.inSeason = true;
    season.seasonYear = 2027;

    await runAt('2027-04-01T17:00');
    await runAt('2027-04-01T18:00');

    expect(scrapeStandings.mock.calls).toEqual([[2027], [2027]]);
  });
});

describe('ScrapeScheduler.scrapePlayerMovements', () => {
  it('선수 이동 현황 수집을 부르고 실패해도 던지지 않는다', async () => {
    const error = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const scrape = jest
      .fn<Promise<unknown>, []>()
      .mockRejectedValue(new Error('kbo down'));
    const scheduler = new ScrapeScheduler(
      {} as unknown as ScrapeService,
      {} as unknown as GameService,
      seasonServiceStub({ inSeason: false }),
      { scrape } as unknown as PlayerMovementScrapeService,
    );

    await expect(scheduler.scrapePlayerMovements()).resolves.toBeUndefined();

    expect(scrape).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('player-movements scrape failed: kbo down'),
    );
    jest.restoreAllMocks();
  });

  it('앞 회차가 아직 돌고 있으면 이번 회차는 건너뛰고, 끝나면 다음 회차는 다시 돈다', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    let finish: () => void = () => undefined;
    const scrape = jest
      .fn<Promise<unknown>, []>()
      .mockImplementationOnce(
        () => new Promise<unknown>((resolve) => (finish = () => resolve({}))),
      )
      .mockResolvedValue({});
    const scheduler = new ScrapeScheduler(
      {} as unknown as ScrapeService,
      {} as unknown as GameService,
      seasonServiceStub({ inSeason: false }),
      { scrape } as unknown as PlayerMovementScrapeService,
    );

    const first = scheduler.scrapePlayerMovements();
    await scheduler.scrapePlayerMovements();
    expect(scrape).toHaveBeenCalledTimes(1);

    finish();
    await first;
    await scheduler.scrapePlayerMovements();
    expect(scrape).toHaveBeenCalledTimes(2);
    jest.restoreAllMocks();
  });
});
