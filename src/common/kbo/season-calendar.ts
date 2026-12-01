import { addDays } from './kst';

/** 정규시즌 개막 이만큼 전부터 새 시즌을 현재 시즌으로 본다. 시범경기는 수집하지 않는다. */
export const SEASON_SWITCH_LEAD_DAYS = 7;
/** 경기가 이 범위(어제 ~ 7일 뒤) 안에 있으면 시즌 중으로 보고 수집 크론을 평소대로 돌린다. */
export const IN_SEASON_LOOKBEHIND_DAYS = 1;
export const IN_SEASON_LOOKAHEAD_DAYS = 7;

export interface SeasonOpener {
  seasonYear: number;
  /** 그 시즌 정규시즌 첫 경기일 ("YYYY-MM-DD"). */
  firstGameDate: string;
}

/**
 * 현재 시즌 = 정규시즌 개막 7일 전이 지난 가장 최근 시즌. 개막 전 비시즌에는 직전 시즌을 그대로 쓴다.
 * 일정이 하나도 없으면(빈 DB) KST 오늘의 연도를 쓴다.
 */
export function resolveCurrentSeasonYear(
  openers: SeasonOpener[],
  todayKst: string,
): number {
  const switchBy = addDays(todayKst, SEASON_SWITCH_LEAD_DAYS);
  const started = openers
    .filter((opener) => opener.firstGameDate <= switchBy)
    .map((opener) => opener.seasonYear);
  return started.length > 0
    ? Math.max(...started)
    : Number(todayKst.slice(0, 4));
}

/** 비상용 덮어쓰기 값(`CURRENT_SEASON_YEAR`)을 읽는다. 비었거나 형식이 틀리면 undefined. */
export function parseSeasonYearOverride(
  raw: string | undefined,
): number | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const value = raw.trim();
  return /^\d{4}$/.test(value) ? Number(value) : undefined;
}
