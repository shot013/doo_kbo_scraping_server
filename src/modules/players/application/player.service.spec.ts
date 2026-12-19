import { GameStatService } from '../../game-stats/application/game-stat.service';
import { PlateAppearanceService } from '../../plate-appearances/application/plate-appearance.service';
import { SeasonBattingStatService } from '../../season-stats/application/season-batting-stat.service';
import { SeasonPitchingStatService } from '../../season-stats/application/season-pitching-stat.service';
import { Player, PlayerPosition } from '../domain/entities/player.entity';
import type { PlayerRepository } from '../domain/repositories/player.repository';
import { computeMinAtBatsThreshold, PlayerService } from './player.service';

describe('computeMinAtBatsThreshold', () => {
  it('시즌 개막 첫 달에는 최소 기준(1타수)을 반환한다', () => {
    const result = computeMinAtBatsThreshold(2026, new Date(2026, 2, 15)); // 2026-03-15
    expect(result).toBe(1);
  });

  it('개막 전에 조회해도 최소 기준(1타수)을 반환한다', () => {
    const result = computeMinAtBatsThreshold(2026, new Date(2026, 0, 1)); // 2026-01-01
    expect(result).toBe(1);
  });

  it('시즌 중반(경과 6개월)에는 비례해 기준이 올라간다', () => {
    const result = computeMinAtBatsThreshold(2026, new Date(2026, 7, 20)); // 2026-08-20
    expect(result).toBe(3); // ceil(6 * 0.5)
  });

  it('정규시즌 종료 이후에는 최대 기준(8개월치)으로 고정된다', () => {
    const duringOffseason = computeMinAtBatsThreshold(
      2026,
      new Date(2026, 11, 1),
    ); // 2026-12-01
    const muchLater = computeMinAtBatsThreshold(2024, new Date(2026, 7, 20));
    expect(duringOffseason).toBe(4); // ceil(8 * 0.5)
    expect(muchLater).toBe(4);
  });
});

describe('PlayerService 월별 기록', () => {
  const gameStatService = {
    findMonthlyBattingSplits: jest.fn(),
    findMonthlyPitchingSplits: jest.fn(),
  };
  const service = new PlayerService(
    {} as PlayerRepository,
    {} as SeasonBattingStatService,
    {} as SeasonPitchingStatService,
    gameStatService as unknown as GameStatService,
    {} as PlateAppearanceService,
  );

  function buildPlayer(position: PlayerPosition): Player {
    const now = new Date('2026-12-19T00:00:00Z');
    return new Player({
      id: 79215,
      teamCode: 'LG',
      teamName: 'LG 트윈스',
      name: '홍길동',
      position,
      backNumber: 10,
      birthDate: null,
      heightCm: null,
      weightKg: null,
      school: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('타자는 월별 타율을 여섯 칸으로 돌려주고 월별 평균자책은 빈 배열이다', async () => {
    gameStatService.findMonthlyBattingSplits.mockResolvedValue([
      { month: 5, games: 20, atBats: 80, hits: 24 },
    ]);
    const batter = buildPlayer(PlayerPosition.OUTFIELDER);

    const batting = await service.getMonthlyBattingStats(batter, 2026);
    const pitching = await service.getMonthlyPitchingStats(batter, 2026);

    expect(gameStatService.findMonthlyBattingSplits).toHaveBeenCalledWith(
      79215,
      2026,
    );
    expect(batting).toHaveLength(6);
    expect(batting[1]).toMatchObject({ label: '5월', avg: '0.300' });
    expect(pitching).toEqual([]);
    expect(gameStatService.findMonthlyPitchingSplits).not.toHaveBeenCalled();
  });

  it('투수는 월별 평균자책을 돌려주고 월별 타율은 빈 배열이다', async () => {
    gameStatService.findMonthlyPitchingSplits.mockResolvedValue([
      { month: 7, games: 5, outs: 90, earnedRuns: 10 },
    ]);
    const pitcher = buildPlayer(PlayerPosition.PITCHER);

    const pitching = await service.getMonthlyPitchingStats(pitcher, 2026);
    const batting = await service.getMonthlyBattingStats(pitcher, 2026);

    expect(pitching[3]).toMatchObject({
      label: '7월',
      inningsPitched: '30.0',
      era: '3.00',
    });
    expect(batting).toEqual([]);
    expect(gameStatService.findMonthlyBattingSplits).not.toHaveBeenCalled();
  });
});
