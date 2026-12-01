import { Controller, Get, Header, Query } from '@nestjs/common';
import { parseEnumQuery } from '../../../common/http/query-params';
import { AppNoticesService, PublicAppNotice } from './app-notices.service';

const PLATFORMS = { android: 'android', ios: 'ios' } as const;

type Q = Record<string, unknown>;

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * 앱이 열릴 때마다 부르는 진입 차단 공지 조회 (로그인 없음).
 * 켜고 끈 결과가 바로 반영되도록 서버·중간 캐시를 쓰지 않는다.
 */
@Controller('app-notices')
export class AppNoticesController {
  constructor(private readonly service: AppNoticesService) {}

  @Get('active')
  @Header('Cache-Control', 'no-store')
  async active(@Query() q: Q): Promise<{ notice: PublicAppNotice | null }> {
    // platform은 아직 판정에 쓰지 않는다. OS별 조건을 붙일 때를 위해 형식만 본다.
    parseEnumQuery('platform', asString(q.platform), PLATFORMS);
    return this.service.findActive(asString(q.appVersion));
  }
}
