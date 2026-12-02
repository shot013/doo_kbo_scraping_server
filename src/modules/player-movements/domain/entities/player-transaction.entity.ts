/**
 * KBO 선수 이동 현황(`/Player/Trade.aspx`)의 항목 번호(`bdSc`) 중 전력 보강 현황에 쓰는 것.
 * 개명·등번호 변경·부상자 명단·경조휴가·참가활동 정지는 수집하지 않는다 (KAN-113, KAN-123).
 */
export const KBO_TRANSACTION_CATEGORY = {
  MILITARY_RESERVE: 2,
  MILITARY_RESERVE_RELEASE: 3,
  REGISTRATION: 5,
  WAIVER: 7,
  VOLUNTARY_RETIRE: 8,
  REINSTATEMENT: 9,
  FREE_AGENT_RELEASE: 10,
  TRADE: 11,
  TRADE_WAIVER: 12,
  FA_CONTRACT: 13,
  FA_ELIGIBLE: 14,
  SECOND_DRAFT: 15,
  FA_COMPENSATION: 16,
  OVERSEAS_FA_CONTRACT: 17,
  REHAB: 21,
  FOREIGN_REHAB: 23,
  RELEASE_SUSPENDED: 24,
} as const;

/** 수집하는 항목 번호 목록. 수집기가 이 순서대로 하나씩 요청한다. */
export const COLLECTED_TRANSACTION_CATEGORIES: readonly number[] =
  Object.values(KBO_TRANSACTION_CATEGORY);

/** 저장 전 값. 수집기가 만들고 저장소가 id·시각을 붙인다. */
export interface PlayerTransactionData {
  /** KBO 공시일 ("YYYY-MM-DD"). */
  announcedOn: string;
  /** KBO 항목 번호(`bdSc`). */
  categoryCode: number;
  /** KBO 표의 항목 이름 그대로 (예: "트레이드"). */
  categoryName: string;
  /** 표의 팀 칸. 트레이드·보상선수·2차 드래프트는 받은 구단이다. */
  teamCode: string;
  playerName: string;
  /** "선수(포지션)"의 괄호 안. 없으면 빈 문자열. */
  position: string;
  /** 표의 비고 칸 그대로. 비었으면 빈 문자열. */
  note: string;
}

export interface PlayerTransactionProps extends PlayerTransactionData {
  id: number;
  createdAt: Date;
  /** 수집이 이 줄을 마지막으로 다시 저장한 시각. */
  updatedAt: Date;
}

/** KBO 선수 이동 현황 표의 한 줄 (원본 공시). 방향·구분은 조회할 때 계산한다. */
export class PlayerTransaction {
  readonly id: number;
  readonly announcedOn: string;
  readonly categoryCode: number;
  readonly categoryName: string;
  readonly teamCode: string;
  readonly playerName: string;
  readonly position: string;
  readonly note: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(props: PlayerTransactionProps) {
    Object.assign(this, props);
  }
}
