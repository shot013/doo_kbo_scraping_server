import { toKst } from '../../../common/kbo/kst';
import { Game, GameStatus } from '../../game/domain/entities/game.entity';

/** 매시 정각 스크랩을 돌리는 KST 시각 (17시~다음날 1시). 경기가 없는 날의 기본 주기다. */
export const EVENING_HOURS = [17, 18, 19, 20, 21, 22, 23, 0, 1];
/**
 * 비시즌(앞뒤 일주일 안에 경기가 없음)에는 저녁 회차 중 이 시각에만 일정·순위·시즌 기록을 받는다.
 * 비시즌에 매시간 돌면 경기 0건이 실패로 쌓이고, 바뀌지 않는 페이지를 하루 9번 요청한다 (KAN-80).
 */
export const OFF_SEASON_HOUR = 17;
/** 가장 이른 경기(14시)보다 앞서 프리뷰(경기 시작 전 데이터)를 미리 받아온다. */
export const DAILY_PREVIEW_HOUR = 9;
export const DAILY_ROSTER_HOUR = 18;
/**
 * KBO 선수 이동 현황(전력 보강 현황, KAN-113)을 받는 KST 시각. 공시가 올라온 뒤 앱에 빨리 보이도록
 * 공시가 올라오는 낮과 저녁에 매시간 받고, 새 공시가 거의 없는 밤에는 KBO에 요청하지 않는다.
 */
export const PLAYER_MOVEMENT_HOURS = [
  9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
];
/**
 * 선수 이동 수집은 정각이 아니라 이 분에 돈다. 정각에는 일정·순위·시즌 기록(저녁 회차와 비시즌 17시),
 * 프리뷰(9시), 로스터(18시) 수집이 KBO에 요청하므로, 같은 사이트에 두 수집의 요청이 겹치지 않게 비켜 둔다.
 */
export const PLAYER_MOVEMENT_MINUTE = 30;
/** 비시즌에 다음 시즌 개막 일정을 미리 확인하는 달. 개막은 3월 말이고 늦어도 4월 초다. */
export const NEXT_SEASON_OPENING_MONTHS = ['03', '04'];

/** 경기 시작 이만큼 전부터 경기 시간대로 보고 스크랩한다. */
const GAME_WINDOW_LEAD_MS = 10 * 60 * 1000;
/**
 * KBO가 끝내 종료 처리를 하지 않는 경기(서스펜디드 등)를 무한히 폴링하지 않도록,
 * 시작 후 이 시간이 지나면 FINISHED가 아니어도 경기 시간대에서 뺀다.
 */
const GAME_WINDOW_MAX_MS = 6 * 60 * 60 * 1000;

/** 매시 정각 크론의 실행 중 경기가 없어도 스크랩하는 저녁(17시~다음날 1시) 회차인지. */
export function isEveningHourlySlot(now: Date): boolean {
  const { hour, minute } = toKst(now);
  return minute < 5 && EVENING_HOURS.includes(hour);
}

/**
 * 경기 시작 10분 전부터 FINISHED가 될 때까지(최대 6시간)를 경기 시간대로 본다.
 * FINISHED는 KBO가 최종 스코어와 리뷰 링크를 준 상태라 이후로는 바뀌지 않는다.
 */
export function isInGameWindow(game: Game, now: Date): boolean {
  if (
    game.status === GameStatus.FINISHED ||
    game.status === GameStatus.CANCELLED ||
    game.status === GameStatus.POSTPONED
  ) {
    return false;
  }
  const startsAt = game.scheduledAt.getTime();
  const time = now.getTime();
  return (
    time >= startsAt - GAME_WINDOW_LEAD_MS &&
    time <= startsAt + GAME_WINDOW_MAX_MS
  );
}
