import { Controller, Get, Query } from '@nestjs/common';
import { parsePositiveIntQuery } from '../../../common/http/query-params';
import {
  PlayerMovementsResult,
  PlayerMovementsService,
} from './player-movements.service';

type Q = Record<string, unknown>;

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * 비시즌 홈의 전력 보강 현황 (로그인 없음, KAN-113). 앱이 구단별 수와 목록을 응답 하나로 계산하도록
 * `limit`을 주지 않으면 시즌 대비 기간 전체(수백 줄, 최대 MAX_LIMIT)를 한 쪽에 담는다.
 */
@Controller('player-movements')
export class PlayerMovementsController {
  constructor(private readonly service: PlayerMovementsService) {}

  @Get()
  findBySeason(@Query() q: Q): Promise<PlayerMovementsResult> {
    return this.service.findBySeason(
      parsePositiveIntQuery('seasonYear', asString(q.seasonYear)),
      {
        page: parsePositiveIntQuery('page', asString(q.page)),
        limit: parsePositiveIntQuery('limit', asString(q.limit)),
      },
    );
  }
}
