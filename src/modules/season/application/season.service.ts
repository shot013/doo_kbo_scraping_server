import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { addDays, toKst } from '../../../common/kbo/kst';
import {
  IN_SEASON_LOOKAHEAD_DAYS,
  IN_SEASON_LOOKBEHIND_DAYS,
  parseSeasonYearOverride,
  resolveCurrentSeasonYear,
  SeasonOpener,
} from '../../../common/kbo/season-calendar';
import { GameService } from '../../game/application/game.service';

/** API 요청마다 DB를 읽지 않도록 시즌별 개막일 목록을 이만큼 기억한다. 개막일은 하루에 한 번도 잘 안 바뀐다. */
const OPENERS_CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * "현재 시즌"을 정하는 유일한 곳. API 기본값, 크론, 수동 수집이 모두 이것을 쓴다.
 * `new Date().getFullYear()`를 쓰면 운영 컨테이너(UTC)에서 1월 1일 09:00 KST에 데이터가 없는
 * 새 시즌으로 넘어가 순위·팀·기록 화면이 빈다 (KAN-80).
 */
@Injectable()
export class SeasonService {
  private readonly logger = new Logger(SeasonService.name);
  private readonly override: number | undefined;
  private openersCache: { value: SeasonOpener[]; expiresAt: number } | null =
    null;

  constructor(
    private readonly gameService: GameService,
    configService: ConfigService,
  ) {
    const raw = configService.get<string>('CURRENT_SEASON_YEAR');
    this.override = parseSeasonYearOverride(raw);
    if (raw && raw.trim() !== '' && this.override === undefined) {
      this.logger.warn(
        `CURRENT_SEASON_YEAR is not a 4-digit year and is ignored: ${raw}`,
      );
    }
  }

  async getCurrentSeasonYear(now: Date = new Date()): Promise<number> {
    if (this.override !== undefined) return this.override;
    const todayKst = toKst(now).date;
    try {
      return resolveCurrentSeasonYear(await this.getOpeners(now), todayKst);
    } catch (error) {
      this.logger.error(
        `failed to load season openers, falling back to KST year: ${error instanceof Error ? error.message : String(error)}`,
      );
      return Number(todayKst.slice(0, 4));
    }
  }

  /** 요청에 시즌이 있으면 그대로, 없으면 현재 시즌. */
  async resolveSeasonYear(requested: number | undefined): Promise<number> {
    return requested ?? this.getCurrentSeasonYear();
  }

  /** 어제 ~ 7일 뒤 사이에 경기가 있으면 시즌 중이다. 비시즌에는 수집 크론을 줄인다. */
  async isInSeason(now: Date = new Date()): Promise<boolean> {
    const todayKst = toKst(now).date;
    const count = await this.gameService.countBetween(
      addDays(todayKst, -IN_SEASON_LOOKBEHIND_DAYS),
      addDays(todayKst, IN_SEASON_LOOKAHEAD_DAYS),
    );
    return count > 0;
  }

  private async getOpeners(now: Date): Promise<SeasonOpener[]> {
    if (this.openersCache && this.openersCache.expiresAt > now.getTime()) {
      return this.openersCache.value;
    }
    const value = await this.gameService.findSeasonOpeners();
    this.openersCache = {
      value,
      expiresAt: now.getTime() + OPENERS_CACHE_TTL_MS,
    };
    return value;
  }
}
