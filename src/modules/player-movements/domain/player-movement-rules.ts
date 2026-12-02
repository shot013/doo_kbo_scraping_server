import { addDays } from '../../../common/kbo/kst';
import { KBO_TEAMS } from '../../../common/kbo/kbo-team';
import {
  KBO_TRANSACTION_CATEGORY as C,
  PlayerTransaction,
} from './entities/player-transaction.entity';

export type MovementDirection = 'in' | 'stay' | 'out';
export type MovementType =
  | 'fa'
  | 'trade'
  | 'second_draft'
  | 'compensation'
  | 'release'
  | 'voluntary_retire'
  | 'military'
  | 'registration'
  | 'reinstatement'
  | 'rehab'
  | 'fa_eligible';

/** 앱에 보이는 선수 한 명의 이동 하나. 공시 한 줄이 영입·이탈 두 항목이 될 수 있다. */
export interface PlayerMovement {
  /** `{공시 줄 id}-{in|out|stay|fa}`. */
  id: string;
  date: string;
  teamCode: string;
  /** FA 계약인데 잔류·이적을 정하지 못했거나 FA 자격취득이면 null. */
  direction: MovementDirection | null;
  type: MovementType;
  /** KBO 표의 항목 이름 그대로 (예: "웨이버", "치료·재활명단"). */
  category: string;
  playerName: string;
  position: string;
  otherTeamCode: string | null;
  /** 주요 이동(FA, 트레이드, 2차 드래프트, 보상선수). 그 밖의 종류는 false. */
  major: boolean;
  /** 구단별 영입·잔류·이탈 수에 세는지. 치료·재활과 FA 자격취득은 false (팀을 떠나는 일이 아니다, KAN-123). */
  counted: boolean;
  /** 신인 지명권 트레이드의 "2027 신인드래프트 3R"처럼 비고에서 뗀 설명. 보통 null. */
  detail: string | null;
}

/**
 * FA 계약 이전에 이 기간 안의 FA 자격취득 기록을 찾는다. 자격취득은 11월에 공시되고
 * 해를 넘겨 2월까지 계약하는 선수가 있어, 한 해 전 자격취득까지 닿게 넉넉히 둔다.
 */
export const FA_ELIGIBILITY_LOOKBACK_DAYS = 550;

/** 표에서 "선수(포지션)" 칸에 신인 지명권 트레이드가 "신인(지명권)"으로 나온다. */
const DRAFT_PICK_POSITION = '지명권';

const TRANSFER_TYPES = new Map<number, MovementType>([
  [C.TRADE, 'trade'],
  [C.TRADE_WAIVER, 'trade'],
  [C.SECOND_DRAFT, 'second_draft'],
  [C.FA_COMPENSATION, 'compensation'],
]);

const DEPARTURE_TYPES = new Map<number, MovementType>([
  [C.FREE_AGENT_RELEASE, 'release'],
  [C.WAIVER, 'release'],
  [C.MILITARY_RESERVE_RELEASE, 'release'],
  [C.RELEASE_SUSPENDED, 'release'],
  [C.VOLUNTARY_RETIRE, 'voluntary_retire'],
  [C.MILITARY_RESERVE, 'military'],
  [C.REHAB, 'rehab'],
  [C.FOREIGN_REHAB, 'rehab'],
]);

const ARRIVAL_TYPES = new Map<number, MovementType>([
  [C.REGISTRATION, 'registration'],
  [C.REINSTATEMENT, 'reinstatement'],
]);

/** 이탈 목록에 보이되 수에는 세지 않는 종류. */
const UNCOUNTED_TYPES: ReadonlySet<MovementType> = new Set([
  'rehab',
  'fa_eligible',
]);

const TEAM_CODE_BY_SHORT_NAME = new Map(
  KBO_TEAMS.map((team) => [team.shortName, team.code]),
);

/** 비고 끝의 "키움→롯데". 지명권 트레이드는 "2027 신인드래프트 3R, 삼성→NC"처럼 앞에 설명이 붙는다. */
const TRANSFER_NOTE_PATTERN = /^(?:(.*?),\s*)?([^,→]+?)\s*→\s*([^,→]+?)\s*$/;

/** 비고에서 보낸 구단 코드와 앞 설명을 읽는다. 읽지 못하면 null. */
export function parseTransferNote(note: string): {
  fromTeamCode: string | null;
  detail: string | null;
} {
  const match = TRANSFER_NOTE_PATTERN.exec(note.trim());
  if (!match) return { fromTeamCode: null, detail: null };
  const detail = match[1]?.trim() || null;
  return {
    fromTeamCode: TEAM_CODE_BY_SHORT_NAME.get(match[2].trim()) ?? null,
    detail,
  };
}

/**
 * 기간 안의 공시를 앱 항목으로 바꾼다. `history`는 FA 판단에 쓸 자격취득 기록을 담은 더 넓은 범위의
 * 공시이며(기간 안의 것을 포함해도 된다). 기간 안의 자격취득 줄은 수에 세지 않는 `fa_eligible`
 * 항목으로 넣는다(2026-12-02 사용자 결정). 입력 순서를 지킨다.
 */
export function toPlayerMovements(
  transactions: readonly PlayerTransaction[],
  history: readonly PlayerTransaction[],
): PlayerMovement[] {
  const eligibilities = history.filter(
    (row) => row.categoryCode === C.FA_ELIGIBLE,
  );
  return transactions.flatMap((row) => toMovements(row, eligibilities));
}

function toMovements(
  row: PlayerTransaction,
  eligibilities: readonly PlayerTransaction[],
): PlayerMovement[] {
  const transferType = TRANSFER_TYPES.get(row.categoryCode);
  if (transferType) return transferMovements(row, transferType);

  const departureType = DEPARTURE_TYPES.get(row.categoryCode);
  if (departureType) {
    return [movement(row, 'out', departureType, null, false, null)];
  }

  if (row.categoryCode === C.FA_ELIGIBLE) {
    return [movement(row, null, 'fa_eligible', null, false, null)];
  }

  const arrivalType = ARRIVAL_TYPES.get(row.categoryCode);
  if (arrivalType) {
    return [movement(row, 'in', arrivalType, null, false, null)];
  }

  if (
    row.categoryCode === C.FA_CONTRACT ||
    row.categoryCode === C.OVERSEAS_FA_CONTRACT
  ) {
    return faMovements(row, findEligibility(row, eligibilities));
  }
  return [];
}

/** 받은 구단(표의 팀 칸)에 영입, 비고의 보낸 구단에 이탈. */
function transferMovements(
  row: PlayerTransaction,
  type: MovementType,
): PlayerMovement[] {
  const { fromTeamCode, detail } = parseTransferNote(row.note);
  const sender =
    fromTeamCode && fromTeamCode !== row.teamCode ? fromTeamCode : null;
  const result = [movement(row, 'in', type, sender, true, detail)];
  if (sender) {
    result.push({
      ...movement(row, 'out', type, row.teamCode, true, detail),
      teamCode: sender,
    });
  }
  return result;
}

/**
 * 자격취득 때 팀과 계약 팀이 같으면 잔류, 다르면 계약 구단 영입과 원 구단 이탈.
 * 자격취득 기록이 없으면 방향 없이 둔다. 해외 복귀 FA는 국내 자격취득이 없어 영입으로 본다.
 */
function faMovements(
  row: PlayerTransaction,
  eligibility: PlayerTransaction | null,
): PlayerMovement[] {
  if (!eligibility) {
    return row.categoryCode === C.OVERSEAS_FA_CONTRACT
      ? [movement(row, 'in', 'fa', null, true, null)]
      : [movement(row, null, 'fa', null, true, null)];
  }
  if (eligibility.teamCode === row.teamCode) {
    return [movement(row, 'stay', 'fa', null, true, null)];
  }
  return [
    movement(row, 'in', 'fa', eligibility.teamCode, true, null),
    {
      ...movement(row, 'out', 'fa', row.teamCode, true, null),
      teamCode: eligibility.teamCode,
    },
  ];
}

/** 같은 이름의 자격취득 중 계약일 이전 가장 최근 것. 포지션까지 같은 줄을 먼저 본다(동명이인). */
export function findEligibility(
  contract: PlayerTransaction,
  eligibilities: readonly PlayerTransaction[],
): PlayerTransaction | null {
  const earliest = addDays(contract.announcedOn, -FA_ELIGIBILITY_LOOKBACK_DAYS);
  const candidates = eligibilities.filter(
    (row) =>
      row.playerName === contract.playerName &&
      row.announcedOn <= contract.announcedOn &&
      row.announcedOn >= earliest,
  );
  const samePosition = candidates.filter(
    (row) => row.position === contract.position,
  );
  const pool = samePosition.length > 0 ? samePosition : candidates;
  return pool.reduce<PlayerTransaction | null>(
    (latest, row) =>
      latest === null || row.announcedOn > latest.announcedOn ? row : latest,
    null,
  );
}

function movement(
  row: PlayerTransaction,
  direction: MovementDirection | null,
  type: MovementType,
  otherTeamCode: string | null,
  major: boolean,
  detail: string | null,
): PlayerMovement {
  const isDraftPick = row.position === DRAFT_PICK_POSITION;
  return {
    id: `${row.id}-${direction ?? 'fa'}`,
    date: row.announcedOn,
    teamCode: row.teamCode,
    direction,
    type,
    category: row.categoryName,
    playerName: isDraftPick ? '신인 지명권' : row.playerName,
    position: row.position,
    otherTeamCode,
    major,
    counted: !UNCOUNTED_TYPES.has(type),
    detail,
  };
}

/** 한국시리즈 경기 결과 (시즌 끝 판정용). */
export interface KoreanSeriesGameResult {
  gameDate: string;
  homeTeamCode: string;
  awayTeamCode: string;
  homeScore: number | null;
  awayScore: number | null;
}

/** 한국시리즈 우승 팀이 나온 경기 수 (7전 4선승). */
const KOREAN_SERIES_WINS_TO_CLINCH = 4;

/**
 * 종료된 한국시리즈 경기에서 한 팀이 4승을 채웠으면 그 시즌의 마지막 경기일, 아니면 null.
 * 남은 경기가 예정 상태로 남아 있어도 우승이 정해진 날을 끝으로 본다.
 */
export function resolveSeasonEnd(
  finishedKoreanSeriesGames: readonly KoreanSeriesGameResult[],
): string | null {
  const wins = new Map<string, number>();
  let lastDate: string | null = null;
  for (const game of finishedKoreanSeriesGames) {
    if (game.homeScore === null || game.awayScore === null) continue;
    if (lastDate === null || game.gameDate > lastDate) lastDate = game.gameDate;
    if (game.homeScore === game.awayScore) continue;
    const winner =
      game.homeScore > game.awayScore ? game.homeTeamCode : game.awayTeamCode;
    wins.set(winner, (wins.get(winner) ?? 0) + 1);
  }
  const decided = [...wins.values()].some(
    (count) => count >= KOREAN_SERIES_WINS_TO_CLINCH,
  );
  return decided ? lastDate : null;
}

/**
 * "N 시즌 대비" 기간. 직전 시즌 한국시리즈가 끝난 다음 날부터 그 시즌 한국시리즈가 끝난 날까지다.
 * 직전 시즌의 끝을 모르면 직전 해 11월 1일부터, 그 시즌이 아직 안 끝났으면 끝이 없다(null).
 */
export function resolveMovementPeriod(
  seasonYear: number,
  previousSeasonEnd: string | null,
  seasonEnd: string | null,
): { from: string; to: string | null } {
  return {
    from: previousSeasonEnd
      ? addDays(previousSeasonEnd, 1)
      : `${seasonYear - 1}-11-01`,
    to: seasonEnd,
  };
}

/** 요청에 시즌이 없을 때: 현재 시즌의 한국시리즈가 끝났으면 다음 시즌, 아니면 현재 시즌. */
export function resolveTargetSeasonYear(
  currentSeasonYear: number,
  currentSeasonEnd: string | null,
  todayKst: string,
): number {
  return currentSeasonEnd !== null && todayKst > currentSeasonEnd
    ? currentSeasonYear + 1
    : currentSeasonYear;
}
