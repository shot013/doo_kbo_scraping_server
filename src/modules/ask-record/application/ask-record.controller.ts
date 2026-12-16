import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { getClientInfo } from '../../../common/http/client-info';
import { FixedWindowLimiter } from '../../../common/http/fixed-window-limiter';
import {
  AskAnswer,
  isUuid,
  parseAskRequest,
  parseFeedbackRequest,
} from '../domain/ask-record';
import { AskRecordService, readLimit } from './ask-record.service';
import { ASK_RECORD_SUGGESTIONS } from './suggestions';

const WINDOW_MS = 60_000;
/** IP 분당 한도(.env, 0이면 제한 없음). 다시 켤 때 기획 값은 5. */
export const IP_LIMIT_PER_MINUTE_KEY = 'ASK_RECORD_IP_LIMIT_PER_MINUTE';

/**
 * 기록 질문(KAN-164). 로그인 없이 열려 있어 IP 분당, 설치·전체 하루 횟수를 제한할 수 있다.
 * 한도는 .env로 정하고 기본은 제한 없음이다. IP 한도가 꺼져 있으면 IP를 읽지 않는다.
 */
@Controller('ask-record')
export class AskRecordController {
  private readonly ipLimiter: FixedWindowLimiter | null;

  constructor(
    private readonly service: AskRecordService,
    private readonly config: ConfigService,
  ) {
    const perMinute = readLimit(config, IP_LIMIT_PER_MINUTE_KEY);
    this.ipLimiter =
      perMinute > 0 ? new FixedWindowLimiter(perMinute, WINDOW_MS) : null;
  }

  @Post()
  @HttpCode(200)
  async ask(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AskAnswer> {
    const parsed = parseAskRequest(body);
    if (!parsed.ok) throw new BadRequestException(parsed.reason);

    if (this.ipLimiter) {
      const { ip } = getClientInfo(
        req,
        this.config.get<string>('CLOUDFRONT_ORIGIN_SECRET') || undefined,
      );
      const retryAfterMs = this.ipLimiter.hit(ip);
      if (retryAfterMs > 0) {
        this.throwLimited(res, 'IP_MINUTE', Math.ceil(retryAfterMs / 1000));
      }
    }

    const outcome = await this.service.ask(
      parsed.value.installId,
      parsed.value.question,
    );
    if (outcome.kind === 'limited') {
      this.throwLimited(res, outcome.limit, outcome.retryAfterSeconds);
    }
    if (outcome.kind === 'error') {
      throw new HttpException(
        { status: 'ERROR' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    return outcome.body;
  }

  @Post(':answerId/feedback')
  @HttpCode(204)
  async feedback(
    @Param('answerId') answerId: string,
    @Body() body: unknown,
  ): Promise<void> {
    if (!isUuid(answerId)) throw new NotFoundException();
    const parsed = parseFeedbackRequest(body);
    if (!parsed.ok) throw new BadRequestException(parsed.reason);
    const outcome = await this.service.rate(
      answerId,
      parsed.value.installId,
      parsed.value.rating,
    );
    if (outcome === 'not_found') throw new NotFoundException();
    if (outcome === 'already_rated') throw new ConflictException();
  }

  @Get('suggestions')
  async suggestions(): Promise<{
    suggestions: readonly string[];
    seasonRange: string | null;
  }> {
    return {
      suggestions: ASK_RECORD_SUGGESTIONS,
      seasonRange: await this.service.seasonRange(),
    };
  }

  private throwLimited(
    res: Response,
    limit: string,
    retryAfterSeconds: number,
  ): never {
    res.setHeader('Retry-After', String(retryAfterSeconds));
    throw new HttpException(
      { status: 'LIMITED', limit, retryAfterSeconds },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
