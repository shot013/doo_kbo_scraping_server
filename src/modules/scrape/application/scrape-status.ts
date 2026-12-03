import { toKst, toKstGameDay } from '../../../common/kbo/kst';
import { GameStatus } from '../../game/domain/entities/game.entity';
import { ScrapeStatus } from '../../scrape-source-health/domain/entities/scrape-source-health.entity';
import {
  DAILY_PREVIEW_HOUR,
  DAILY_ROSTER_HOUR,
  EVENING_HOURS,
  OFF_SEASON_HOUR,
  PLAYER_MOVEMENT_HOURS,
  PLAYER_MOVEMENT_MINUTE,
} from './scrape-schedule';

/** 예정 회차가 지나고 이만큼 실행 기록이 없으면 멈춤으로 본다. */
export const STALL_GRACE_MS = 30 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export enum ScrapeScheduleKind {
  SCHEDULED = 'SCHEDULED',
  GAME_DAY = 'GAME_DAY',
  MANUAL = 'MANUAL',
}

export enum ScrapeSourceState {
  OK = 'OK',
  STALLED = 'STALLED',
  FAILING = 'FAILING',
  IDLE = 'IDLE',
  MANUAL = 'MANUAL',
}

interface ScheduledSource {
  sourceName: string;
  kind: ScrapeScheduleKind.SCHEDULED;
  /** 이 소스가 도는 KST 정각 목록. 스케줄러와 같은 상수에서 만든다. */
  hours: (inSeason: boolean) => number[];
  /** 회차가 정각이 아니면 그 분. 스케줄러 크론의 분과 같은 상수를 쓴다. */
  minute?: number;
}

interface GameDaySource {
  sourceName: string;
  kind: ScrapeScheduleKind.GAME_DAY;
  /** 스케줄러가 대상으로 삼는 경기 상태. */
  targetStatus: GameStatus;
  /**
   * 그날 실행 기록이 아직 없을 때, 경기 시작 뒤 이만큼 지난 다음 회차부터 예정으로 본다.
   * 경기 상태는 매시 일정 수집이 바꾸고 같은 정각의 이 소스는 바뀌기 전 상태를 읽으므로,
   * 실제 상태가 바뀐 시각보다 늦게 잡아야 오경보가 나지 않는다.
   */
  firstDueAfterStartMs: number;
}

interface ManualSource {
  sourceName: string;
  kind: ScrapeScheduleKind.MANUAL;
}

export type ScrapeSourceSpec = ScheduledSource | GameDaySource | ManualSource;

const eveningOrDaily = (inSeason: boolean): number[] =>
  inSeason ? EVENING_HOURS : [OFF_SEASON_HOUR];

/** 관리자 수집 상태에 보이는 소스. 순서가 응답 순서이고, 기록이 없어도 모두 보낸다. */
export const SCRAPE_SOURCES: ScrapeSourceSpec[] = [
  {
    sourceName: 'kbo-schedule',
    kind: ScrapeScheduleKind.SCHEDULED,
    hours: eveningOrDaily,
  },
  {
    sourceName: 'kbo-team-rank',
    kind: ScrapeScheduleKind.SCHEDULED,
    hours: eveningOrDaily,
  },
  {
    sourceName: 'kbo-season-stats',
    kind: ScrapeScheduleKind.SCHEDULED,
    hours: eveningOrDaily,
  },
  {
    sourceName: 'kbo-game-preview',
    kind: ScrapeScheduleKind.SCHEDULED,
    hours: () => [DAILY_PREVIEW_HOUR],
  },
  {
    sourceName: 'kbo-player-roster',
    kind: ScrapeScheduleKind.SCHEDULED,
    hours: () => [DAILY_ROSTER_HOUR],
  },
  {
    sourceName: 'kbo-player-movements',
    kind: ScrapeScheduleKind.SCHEDULED,
    hours: () => PLAYER_MOVEMENT_HOURS,
    minute: PLAYER_MOVEMENT_MINUTE,
  },
  {
    sourceName: 'naver-box-score',
    kind: ScrapeScheduleKind.GAME_DAY,
    targetStatus: GameStatus.IN_PROGRESS,
    firstDueAfterStartMs: HOUR_MS,
  },
  {
    sourceName: 'naver-play-by-play',
    kind: ScrapeScheduleKind.GAME_DAY,
    targetStatus: GameStatus.FINISHED,
    firstDueAfterStartMs: 5 * HOUR_MS,
  },
  { sourceName: 'naver-box-score-backfill', kind: ScrapeScheduleKind.MANUAL },
  {
    sourceName: 'naver-play-by-play-backfill',
    kind: ScrapeScheduleKind.MANUAL,
  },
];

export interface SourceRunSummary {
  lastRunAt: Date | null;
  lastStatus: ScrapeStatus | null;
  lastSuccessAt: Date | null;
  consecutiveFailures: number;
}

export interface ScrapeSourceStatus extends SourceRunSummary {
  sourceName: string;
  schedule: ScrapeScheduleKind;
  state: ScrapeSourceState;
  expectedAt: Date | null;
  nextExpectedAt: Date | null;
}

/** KST "YYYY-MM-DD"의 hour시 minute분. */
function kstSlot(date: string, hour: number, minute: number): Date {
  return new Date(
    `${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+09:00`,
  );
}

/** now 앞뒤 이틀 안의 KST 회차(각 시의 minute분)를 시간순으로. */
function slotsAround(now: Date, hours: number[], minute: number): Date[] {
  const slots: Date[] = [];
  for (let offset = -2; offset <= 2; offset++) {
    const date = toKst(new Date(now.getTime() + offset * DAY_MS)).date;
    for (const hour of hours) slots.push(kstSlot(date, hour, minute));
  }
  return slots.sort((a, b) => a.getTime() - b.getTime());
}

/** now 이전(같은 시각 포함)의 가장 최근 회차. */
export function previousSlot(
  now: Date,
  hours: number[],
  minute = 0,
): Date | null {
  const past = slotsAround(now, hours, minute).filter(
    (slot) => slot.getTime() <= now.getTime(),
  );
  return past.length > 0 ? past[past.length - 1] : null;
}

/** now 이후의 첫 회차. */
export function nextSlot(now: Date, hours: number[], minute = 0): Date | null {
  return (
    slotsAround(now, hours, minute).find(
      (slot) => slot.getTime() > now.getTime(),
    ) ?? null
  );
}

/** 예정 회차와 마지막 실행으로 상태를 정한다. 멈춤이 실패보다 앞선다. */
function judge(
  run: SourceRunSummary,
  expectedAt: Date | null,
  now: Date,
): ScrapeSourceState {
  if (
    expectedAt !== null &&
    now.getTime() >= expectedAt.getTime() + STALL_GRACE_MS &&
    (run.lastRunAt === null || run.lastRunAt.getTime() < expectedAt.getTime())
  ) {
    return ScrapeSourceState.STALLED;
  }
  if (run.lastStatus === ScrapeStatus.FAILURE) return ScrapeSourceState.FAILING;
  return ScrapeSourceState.OK;
}

export function evaluateScheduledSource(
  source: ScheduledSource,
  run: SourceRunSummary,
  inSeason: boolean,
  now: Date,
): ScrapeSourceStatus {
  const hours = source.hours(inSeason);
  const minute = source.minute ?? 0;
  const expectedAt = previousSlot(now, hours, minute);
  return {
    sourceName: source.sourceName,
    schedule: source.kind,
    ...run,
    state: judge(run, expectedAt, now),
    expectedAt,
    nextExpectedAt: nextSlot(now, hours, minute),
  };
}

export interface GameDayInput {
  /** 이번 경기일 경기 중 이 소스의 대상 상태인 경기의 시작 시각. */
  targetStartTimes: Date[];
  /** 대상 경기 중 가장 이른 시작 시각 이후 이 소스의 첫 실행. */
  firstRunAt: Date | null;
}

export function evaluateGameDaySource(
  source: GameDaySource,
  run: SourceRunSummary,
  input: GameDayInput,
  now: Date,
): ScrapeSourceStatus {
  const base = {
    sourceName: source.sourceName,
    schedule: source.kind,
    ...run,
  };
  if (input.targetStartTimes.length === 0) {
    return {
      ...base,
      state: ScrapeSourceState.IDLE,
      expectedAt: null,
      nextExpectedAt: null,
    };
  }

  const earliestStart = Math.min(
    ...input.targetStartTimes.map((time) => time.getTime()),
  );
  // 실행 기록이 있으면 그때 이미 대상 경기가 있었으므로 그 정각부터 매 회차 돌아야 한다.
  const dueFrom =
    input.firstRunAt !== null
      ? Math.floor(input.firstRunAt.getTime() / HOUR_MS) * HOUR_MS
      : earliestStart + source.firstDueAfterStartMs;
  const latest = previousSlot(now, EVENING_HOURS);
  const expectedAt =
    latest !== null &&
    latest.getTime() >= dueFrom &&
    toKstGameDay(latest) === toKstGameDay(now)
      ? latest
      : null;
  const next = nextSlot(now, EVENING_HOURS);
  return {
    ...base,
    state: judge(run, expectedAt, now),
    expectedAt,
    nextExpectedAt:
      next !== null && toKstGameDay(next) === toKstGameDay(now) ? next : null,
  };
}

export function evaluateManualSource(
  source: ManualSource,
  run: SourceRunSummary,
): ScrapeSourceStatus {
  return {
    sourceName: source.sourceName,
    schedule: source.kind,
    ...run,
    state: ScrapeSourceState.MANUAL,
    expectedAt: null,
    nextExpectedAt: null,
  };
}
