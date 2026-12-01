import {
  PlayerTransaction,
  PlayerTransactionData,
} from '../entities/player-transaction.entity';

export const PLAYER_TRANSACTION_REPOSITORY = Symbol(
  'PLAYER_TRANSACTION_REPOSITORY',
);

export interface PlayerTransactionRepository {
  /**
   * 날짜·항목·팀·선수·포지션이 같은 줄은 덮어쓴다(비고·항목 이름·updatedAt만 바뀜).
   * 같은 수집을 두 번 돌려도 줄이 늘지 않는다.
   */
  upsertMany(items: PlayerTransactionData[], savedAt: Date): Promise<void>;
  /** from~to(포함, "YYYY-MM-DD") 공시. to가 null이면 끝이 없다. 날짜 내림차순, 같은 날은 id 오름차순. */
  findBetween(from: string, to: string | null): Promise<PlayerTransaction[]>;
  /** 가장 최근에 저장된 시각. 저장된 줄이 없으면 null. */
  findLastSavedAt(): Promise<Date | null>;
}
