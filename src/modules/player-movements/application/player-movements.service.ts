import { Inject, Injectable } from '@nestjs/common';
import { addDays, toKst } from '../../../common/kbo/kst';
import {
  buildPaginatedResult,
  MAX_LIMIT,
  normalizePagination,
  PaginationParams,
} from '../../../common/pagination/pagination';
import { GameService } from '../../game/application/game.service';
import { SeasonService } from '../../game/application/season.service';
import { GameSeries, GameStatus } from '../../game/domain/entities/game.entity';
import { PlayerTransactionData } from '../domain/entities/player-transaction.entity';
import {
  FA_ELIGIBILITY_LOOKBACK_DAYS,
  PlayerMovement,
  resolveMovementPeriod,
  resolveSeasonEnd,
  resolveTargetSeasonYear,
  toPlayerMovements,
} from '../domain/player-movement-rules';
import { PLAYER_TRANSACTION_REPOSITORY } from '../domain/repositories/player-transaction.repository';
import type { PlayerTransactionRepository } from '../domain/repositories/player-transaction.repository';

export interface PlayerMovementsResult {
  seasonYear: number;
  from: string;
  to: string | null;
  lastScrapedAt: Date | null;
  movements: PlayerMovement[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** 한 시즌의 한국시리즈는 많아야 7경기(무승부 재경기를 더해도 이보다 적다). */
const KOREAN_SERIES_GAME_LIMIT = 20;

@Injectable()
export class PlayerMovementsService {
  constructor(
    @Inject(PLAYER_TRANSACTION_REPOSITORY)
    private readonly repository: PlayerTransactionRepository,
    private readonly gameService: GameService,
    private readonly seasonService: SeasonService,
  ) {}

  /** 수집기가 부른다. 같은 줄은 덮어써 늘지 않는다. */
  upsertMany(items: PlayerTransactionData[], savedAt: Date): Promise<void> {
    return this.repository.upsertMany(items, savedAt);
  }

  async findBySeason(
    requestedSeasonYear: number | undefined,
    pagination: PaginationParams = {},
    now: Date = new Date(),
  ): Promise<PlayerMovementsResult> {
    const seasonYear =
      requestedSeasonYear ?? (await this.resolveDefaultSeasonYear(now));
    const [previousSeasonEnd, seasonEnd] = await Promise.all([
      this.findSeasonEnd(seasonYear - 1),
      this.findSeasonEnd(seasonYear),
    ]);
    const { from, to } = resolveMovementPeriod(
      seasonYear,
      previousSeasonEnd,
      seasonEnd,
    );
    // 기간 앞의 FA 자격취득까지 함께 읽어 한 번에 판단한다.
    const [history, lastScrapedAt] = await Promise.all([
      this.repository.findBetween(
        addDays(from, -FA_ELIGIBILITY_LOOKBACK_DAYS),
        to,
      ),
      this.repository.findLastSavedAt(),
    ]);
    const inPeriod = history.filter((row) => row.announcedOn >= from);
    const movements = toPlayerMovements(inPeriod, history);
    // 앱은 구단별 수를 시즌 전체로 세므로 limit을 주지 않으면 한 번에 다 준다(MAX_LIMIT).
    // 공시 한 줄이 두 항목이 될 수 있어 DB가 아니라 변환 결과를 자른다.
    const { page, limit, skip } = normalizePagination({
      page: pagination.page,
      limit: pagination.limit ?? MAX_LIMIT,
    });
    const { data, ...paging } = buildPaginatedResult(
      movements.slice(skip, skip + limit),
      movements.length,
      page,
      limit,
    );
    return { seasonYear, from, to, lastScrapedAt, movements: data, ...paging };
  }

  private async resolveDefaultSeasonYear(now: Date): Promise<number> {
    const current = await this.seasonService.getCurrentSeasonYear(now);
    return resolveTargetSeasonYear(
      current,
      await this.findSeasonEnd(current),
      toKst(now).date,
    );
  }

  private async findSeasonEnd(seasonYear: number): Promise<string | null> {
    const { data } = await this.gameService.findAll({
      seasonYear,
      series: GameSeries.KOREAN_SERIES,
      status: GameStatus.FINISHED,
      limit: KOREAN_SERIES_GAME_LIMIT,
    });
    return resolveSeasonEnd(data);
  }
}
