import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { getClientInfo } from '../../../common/http/client-info';
import { parseAppEventBatch } from '../domain/app-event';
import { FixedWindowLimiter } from '../../../common/http/fixed-window-limiter';
import { AppEventIngestResult, AppEventsService } from './app-events.service';

const WINDOW_MS = 60_000;
export const IP_LIMIT_PER_MINUTE = 120;
export const INSTALL_LIMIT_PER_MINUTE = 20;

/** 앱이 모아 보낸 지표 이벤트를 받는다. 로그인 없이 열려 있어 형식 검증과 호출 빈도 제한을 둔다. */
@Controller('app-events')
export class AppEventsController {
  private readonly ipLimiter = new FixedWindowLimiter(
    IP_LIMIT_PER_MINUTE,
    WINDOW_MS,
  );
  private readonly installLimiter = new FixedWindowLimiter(
    INSTALL_LIMIT_PER_MINUTE,
    WINDOW_MS,
  );

  constructor(
    private readonly service: AppEventsService,
    private readonly config: ConfigService,
  ) {}

  @Post()
  @HttpCode(202)
  async ingest(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AppEventIngestResult> {
    const { ip } = getClientInfo(
      req,
      this.config.get<string>('CLOUDFRONT_ORIGIN_SECRET') || undefined,
    );
    this.enforce(res, this.ipLimiter.hit(ip));

    const batch = parseAppEventBatch(body);
    if (!batch.ok) throw new BadRequestException(batch.reason);

    const { events, errors } = this.service.validate(batch.items);
    for (const installId of new Set(events.map((e) => e.installId))) {
      this.enforce(res, this.installLimiter.hit(installId));
    }
    return this.service.ingest(events, errors);
  }

  private enforce(res: Response, retryAfterMs: number): void {
    if (retryAfterMs <= 0) return;
    res.setHeader('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
    throw new HttpException('Too many requests', HttpStatus.TOO_MANY_REQUESTS);
  }
}
