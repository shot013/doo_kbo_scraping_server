import { Repository } from 'typeorm';
import { GameStatOrmEntity } from '../orm/game-stat.orm-entity';
import {
  buildMonthlyAggregateQuery,
  GameStatRepositoryImpl,
} from './game-stat.repository.impl';

describe('buildMonthlyAggregateQuery', () => {
  it('선수·시즌·정규시즌 조건으로 거르고 경기 날짜의 달로 묶는다', () => {
    const { sql, params } = buildMonthlyAggregateQuery({
      statType: 'BATTING',
      playerId: 79215,
      seasonYear: 2026,
      selectExtra: 'SUM(gs.hits)::int AS hits',
    });

    expect(params).toEqual(['BATTING', 79215, 2026]);
    expect(sql).toContain('EXTRACT(MONTH FROM g.game_date)::int AS month');
    expect(sql).toContain(
      'gs.stat_type = $1 AND gs.player_id = $2 AND g.season_year = $3',
    );
    expect(sql).toContain("g.status = 'FINISHED' AND g.series = 'REGULAR'");
    expect(sql).toContain('GROUP BY 1');
    expect(sql).toContain('SUM(gs.hits)::int AS hits');
  });
});

describe('GameStatRepositoryImpl 월별 합산', () => {
  let query: jest.Mock;
  let repository: GameStatRepositoryImpl;

  beforeEach(() => {
    query = jest.fn();
    repository = new GameStatRepositoryImpl({
      query,
    } as unknown as Repository<GameStatOrmEntity>);
  });

  it('타자 월별 행을 숫자로 바꾸고 비어 있는 합계는 0으로 둔다', async () => {
    query.mockResolvedValue([
      { month: '4', games: '20', atBats: '72', hits: '22' },
      { month: '5', games: '1', atBats: null, hits: null },
    ]);

    const rows = await repository.findMonthlyBattingSplits(79215, 2026);

    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params).toEqual(['BATTING', 79215, 2026]);
    expect(rows).toEqual([
      { month: 4, games: 20, atBats: 72, hits: 22 },
      { month: 5, games: 1, atBats: 0, hits: 0 },
    ]);
  });

  it('투수 월별 행은 이닝을 아웃 수로 더해 받는다', async () => {
    query.mockResolvedValue([
      { month: '9', games: '4', outs: '61', earnedRuns: '5' },
    ]);

    const rows = await repository.findMonthlyPitchingSplits(50040, 2026);

    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params).toEqual(['PITCHING', 50040, 2026]);
    expect(sql).toContain('FLOOR(gs.innings_pitched) * 3');
    expect(rows).toEqual([{ month: 9, games: 4, outs: 61, earnedRuns: 5 }]);
  });
});
