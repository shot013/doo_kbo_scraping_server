import { GameStatus } from '../../game/domain/entities/game.entity';
import { ScrapeStatus } from '../../scrape-source-health/domain/entities/scrape-source-health.entity';
import {
  evaluateGameDaySource,
  evaluateManualSource,
  evaluateScheduledSource,
  nextSlot,
  previousSlot,
  SCRAPE_SOURCES,
  ScrapeScheduleKind,
  ScrapeSourceSpec,
  ScrapeSourceState,
  SourceRunSummary,
} from './scrape-status';

/** "2026-11-04T18:30" 같은 KST 시각을 Date로 만든다. */
function kst(localDateTime: string): Date {
  return new Date(`${localDateTime}:00+09:00`);
}

function source<K extends ScrapeScheduleKind>(
  name: string,
): Extract<ScrapeSourceSpec, { kind: K }> {
  const found = SCRAPE_SOURCES.find((item) => item.sourceName === name);
  if (!found) throw new Error(`unknown source ${name}`);
  return found as Extract<ScrapeSourceSpec, { kind: K }>;
}

const NO_RUN: SourceRunSummary = {
  lastRunAt: null,
  lastStatus: null,
  lastSuccessAt: null,
  consecutiveFailures: 0,
};

function ok(at: string): SourceRunSummary {
  return {
    lastRunAt: kst(at),
    lastStatus: ScrapeStatus.SUCCESS,
    lastSuccessAt: kst(at),
    consecutiveFailures: 0,
  };
}

const teamRank = source<ScrapeScheduleKind.SCHEDULED>('kbo-team-rank');
const preview = source<ScrapeScheduleKind.SCHEDULED>('kbo-game-preview');
const playerMovements = source<ScrapeScheduleKind.SCHEDULED>(
  'kbo-player-movements',
);
const boxScore = source<ScrapeScheduleKind.GAME_DAY>('naver-box-score');
const playByPlay = source<ScrapeScheduleKind.GAME_DAY>('naver-play-by-play');

describe('SCRAPE_SOURCES', () => {
  it('보충 2개를 포함해 소스 10개를 고정 순서로 둔다', () => {
    expect(SCRAPE_SOURCES.map((item) => item.sourceName)).toEqual([
      'kbo-schedule',
      'kbo-team-rank',
      'kbo-season-stats',
      'kbo-game-preview',
      'kbo-player-roster',
      'kbo-player-movements',
      'naver-box-score',
      'naver-play-by-play',
      'naver-box-score-backfill',
      'naver-play-by-play-backfill',
    ]);
  });
});

describe('previousSlot / nextSlot', () => {
  it('자정을 넘는 저녁 회차를 KST 기준으로 찾는다', () => {
    const hours = [17, 18, 19, 20, 21, 22, 23, 0, 1];
    expect(previousSlot(kst('2026-11-05T00:40'), hours)).toEqual(
      kst('2026-11-05T00:00'),
    );
    expect(previousSlot(kst('2026-11-05T10:00'), hours)).toEqual(
      kst('2026-11-05T01:00'),
    );
    expect(nextSlot(kst('2026-11-05T01:00'), hours)).toEqual(
      kst('2026-11-05T17:00'),
    );
  });
});

describe('evaluateScheduledSource', () => {
  it('비시즌에는 매일 17시만 예정 회차로 보고, 17시 실행이 있으면 정상이다', () => {
    const result = evaluateScheduledSource(
      teamRank,
      ok('2026-12-01T17:00'),
      false,
      kst('2026-12-01T22:00'),
    );
    expect(result.state).toBe(ScrapeSourceState.OK);
    expect(result.expectedAt).toEqual(kst('2026-12-01T17:00'));
    expect(result.nextExpectedAt).toEqual(kst('2026-12-02T17:00'));
  });

  it('비시즌 17시 회차 뒤 30분이 지나도 실행이 없으면 멈춤이다', () => {
    const before = evaluateScheduledSource(
      teamRank,
      ok('2026-11-30T17:00'),
      false,
      kst('2026-12-01T17:29'),
    );
    const after = evaluateScheduledSource(
      teamRank,
      ok('2026-11-30T17:00'),
      false,
      kst('2026-12-01T17:30'),
    );
    expect(before.state).toBe(ScrapeSourceState.OK);
    expect(after.state).toBe(ScrapeSourceState.STALLED);
  });

  it('시즌 중에는 매시 저녁 회차를 예정으로 보고, 한 회차를 건너뛰면 멈춤이다', () => {
    const result = evaluateScheduledSource(
      teamRank,
      ok('2026-06-10T19:00'),
      true,
      kst('2026-06-10T20:45'),
    );
    expect(result.expectedAt).toEqual(kst('2026-06-10T20:00'));
    expect(result.state).toBe(ScrapeSourceState.STALLED);
  });

  it('0건 성공도 성공이므로 정상이다', () => {
    const result = evaluateScheduledSource(
      preview,
      ok('2026-12-01T09:00'),
      false,
      kst('2026-12-01T12:00'),
    );
    expect(result.state).toBe(ScrapeSourceState.OK);
  });

  it('마지막 실행이 실패면 연속 실패다', () => {
    const run: SourceRunSummary = {
      lastRunAt: kst('2026-12-01T17:01'),
      lastStatus: ScrapeStatus.FAILURE,
      lastSuccessAt: kst('2026-11-28T17:00'),
      consecutiveFailures: 3,
    };
    const result = evaluateScheduledSource(
      teamRank,
      run,
      false,
      kst('2026-12-01T18:00'),
    );
    expect(result.state).toBe(ScrapeSourceState.FAILING);
    expect(result.consecutiveFailures).toBe(3);
  });

  it('기록이 한 번도 없으면 예정 회차 30분 뒤부터 멈춤이다', () => {
    const result = evaluateScheduledSource(
      preview,
      NO_RUN,
      false,
      kst('2026-12-01T09:30'),
    );
    expect(result.state).toBe(ScrapeSourceState.STALLED);
    expect(result.lastRunAt).toBeNull();
  });
});

describe('evaluateScheduledSource: 선수 이동 현황 (9시~21시 매시 30분)', () => {
  it('낮에는 직전 30분 회차를 예정으로 보고 다음 회차는 한 시간 뒤다', () => {
    const result = evaluateScheduledSource(
      playerMovements,
      ok('2026-12-03T14:30'),
      false,
      kst('2026-12-03T15:10'),
    );
    expect(result.state).toBe(ScrapeSourceState.OK);
    expect(result.expectedAt).toEqual(kst('2026-12-03T14:30'));
    expect(result.nextExpectedAt).toEqual(kst('2026-12-03T15:30'));
  });

  it('밤에는 21시 30분 회차가 마지막이고 다음 회차는 다음 날 9시 30분이다', () => {
    const result = evaluateScheduledSource(
      playerMovements,
      ok('2026-12-03T21:30'),
      true,
      kst('2026-12-04T03:00'),
    );
    expect(result.state).toBe(ScrapeSourceState.OK);
    expect(result.expectedAt).toEqual(kst('2026-12-03T21:30'));
    expect(result.nextExpectedAt).toEqual(kst('2026-12-04T09:30'));
  });

  it('한 회차를 건너뛰고 30분이 지나면 멈춤이다', () => {
    const before = evaluateScheduledSource(
      playerMovements,
      ok('2026-12-03T13:30'),
      false,
      kst('2026-12-03T14:59'),
    );
    const after = evaluateScheduledSource(
      playerMovements,
      ok('2026-12-03T13:30'),
      false,
      kst('2026-12-03T15:00'),
    );
    expect(before.state).toBe(ScrapeSourceState.OK);
    expect(after.state).toBe(ScrapeSourceState.STALLED);
  });
});

describe('evaluateGameDaySource', () => {
  it('대상 경기가 없으면 쉬는 중이다 (비시즌 포함)', () => {
    const result = evaluateGameDaySource(
      boxScore,
      NO_RUN,
      { targetStartTimes: [], firstRunAt: null },
      kst('2026-12-01T20:00'),
    );
    expect(result.state).toBe(ScrapeSourceState.IDLE);
    expect(result.expectedAt).toBeNull();
    expect(result.nextExpectedAt).toBeNull();
  });

  it('진행 중 경기가 있는데 시작 1시간 뒤 회차에 실행이 없으면 멈춤이다', () => {
    const input = {
      targetStartTimes: [kst('2026-06-10T18:30')],
      firstRunAt: null,
    };
    const tooEarly = evaluateGameDaySource(
      boxScore,
      NO_RUN,
      input,
      kst('2026-06-10T19:40'),
    );
    const late = evaluateGameDaySource(
      boxScore,
      NO_RUN,
      input,
      kst('2026-06-10T20:30'),
    );
    expect(tooEarly.expectedAt).toBeNull();
    expect(tooEarly.state).toBe(ScrapeSourceState.OK);
    expect(late.expectedAt).toEqual(kst('2026-06-10T20:00'));
    expect(late.state).toBe(ScrapeSourceState.STALLED);
  });

  it('그날 이미 돌기 시작했으면 그 뒤 회차마다 실행이 있어야 한다', () => {
    const result = evaluateGameDaySource(
      playByPlay,
      ok('2026-06-10T21:00'),
      {
        targetStartTimes: [kst('2026-06-10T18:30')],
        firstRunAt: kst('2026-06-10T21:00'),
      },
      kst('2026-06-10T22:40'),
    );
    expect(result.expectedAt).toEqual(kst('2026-06-10T22:00'));
    expect(result.state).toBe(ScrapeSourceState.STALLED);
  });

  it('끝난 경기의 문자중계는 첫 실행 전이면 시작 5시간 뒤 회차부터 판단한다', () => {
    const result = evaluateGameDaySource(
      playByPlay,
      NO_RUN,
      { targetStartTimes: [kst('2026-06-10T18:30')], firstRunAt: null },
      kst('2026-06-10T23:45'),
    );
    expect(result.expectedAt).toBeNull();
    expect(result.state).toBe(ScrapeSourceState.OK);
    expect(result.nextExpectedAt).toEqual(kst('2026-06-11T00:00'));
  });

  it('경기일의 마지막 회차(1시) 뒤에는 다음 예정 회차가 없다', () => {
    const result = evaluateGameDaySource(
      playByPlay,
      ok('2026-06-11T01:00'),
      {
        targetStartTimes: [kst('2026-06-10T18:30')],
        firstRunAt: kst('2026-06-10T22:00'),
      },
      kst('2026-06-11T03:00'),
    );
    expect(result.expectedAt).toEqual(kst('2026-06-11T01:00'));
    expect(result.state).toBe(ScrapeSourceState.OK);
    expect(result.nextExpectedAt).toBeNull();
  });
});

describe('evaluateManualSource', () => {
  it('보충 작업은 실패가 있어도 수동 실행으로 두고 경고하지 않는다', () => {
    const result = evaluateManualSource(
      source<ScrapeScheduleKind.MANUAL>('naver-box-score-backfill'),
      {
        lastRunAt: kst('2026-11-20T10:00'),
        lastStatus: ScrapeStatus.FAILURE,
        lastSuccessAt: null,
        consecutiveFailures: 1,
      },
    );
    expect(result.state).toBe(ScrapeSourceState.MANUAL);
  });
});

it('GameStatus 대상: 박스스코어는 진행 중, 문자중계는 종료 경기', () => {
  expect(boxScore.targetStatus).toBe(GameStatus.IN_PROGRESS);
  expect(playByPlay.targetStatus).toBe(GameStatus.FINISHED);
});
