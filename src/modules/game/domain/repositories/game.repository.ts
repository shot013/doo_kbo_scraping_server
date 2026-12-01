import {
  PaginatedResult,
  SortOrder,
} from '../../../../common/pagination/pagination';
import { Game, GameSeries, GameStatus } from '../entities/game.entity';

export const GAME_REPOSITORY = Symbol('GAME_REPOSITORY');

export type GameSortField =
  'scheduledAt' | 'gameDate' | 'seasonYear' | 'homeScore' | 'awayScore';

export interface GameFilter {
  seasonYear?: number;
  gameDate?: string;
  status?: GameStatus;
  series?: GameSeries;
  teamCode?: string;
  page?: number;
  limit?: number;
  sortBy?: GameSortField;
  sortOrder?: SortOrder;
}

/** 정규시즌 종료 경기의 홈/원정 점수를 팀 단위로 합산한 결과. 팀 득점/실점 계산에 쓰인다. */
export interface TeamRunsAggregate {
  teamCode: string;
  runsScored: number;
  runsAllowed: number;
}

/** 시즌별 정규시즌 첫 경기일. 현재 시즌을 정하는 데 쓴다. */
export interface SeasonOpenerRow {
  seasonYear: number;
  firstGameDate: string;
}

export interface GameRepository {
  findAll(filter?: GameFilter): Promise<PaginatedResult<Game>>;
  findById(id: string): Promise<Game | null>;
  upsert(game: Game): Promise<Game>;
  upsertMany(games: Game[]): Promise<void>;
  /** 특정 팀의 최근 정규시즌 종료 경기를 최신순으로 조회한다. */
  findRecentFinished(teamCode: string, limit: number): Promise<Game[]>;
  aggregateTeamRuns(seasonYear: number): Promise<TeamRunsAggregate[]>;
  findSeasonOpeners(): Promise<SeasonOpenerRow[]>;
  /** 시즌·시리즈와 무관하게 from~to(포함, "YYYY-MM-DD") 사이 경기 수. */
  countBetween(from: string, to: string): Promise<number>;
}
