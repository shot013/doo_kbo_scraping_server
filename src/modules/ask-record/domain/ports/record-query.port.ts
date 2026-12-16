import type { RawResult } from '../result-table';

/** 모델이 쓴 SELECT를 읽기 전용 계정으로 실행한다. MAX_RESULT_ROWS + 1행까지 읽는다. */
export interface RecordQuery {
  isConfigured(): boolean;
  run(sql: string): Promise<RawResult>;
  /** 시즌 기록이 있는 시즌(오름차순). 지시문의 기준 시즌에 쓴다. */
  listSeasons(): Promise<number[]>;
}

export const RECORD_QUERY = Symbol('RECORD_QUERY');
