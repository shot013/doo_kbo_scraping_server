import { Injectable, NestMiddleware } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NextFunction, Request, Response } from 'express';
import { getClientInfo } from '../../../common/http/client-info';
import { UNMATCHED_ROUTE } from '../domain/request-category';
import { RequestMetricsCollector } from './request-metrics.collector';

export const ERROR_MESSAGE_LOCAL = 'metricsErrorMessage';

/** 응답이 끝날 때 라우트 패턴(`/games/:id`)·상태 코드·소요 시간을 수집기에 넘긴다. */
@Injectable()
export class RequestMetricsMiddleware implements NestMiddleware {
  constructor(
    private readonly collector: RequestMetricsCollector,
    private readonly config: ConfigService,
  ) {}

  use(req: Request, res: Response, next: NextFunction): void {
    if (req.method === 'OPTIONS') {
      next();
      return;
    }
    const startedAt = process.hrtime.bigint();
    const at = new Date();

    res.on('finish', () => {
      const durationMs =
        Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const route = req.route as { path?: unknown } | undefined;
      const routePath =
        route && typeof route.path === 'string'
          ? `${req.baseUrl}${route.path}`
          : UNMATCHED_ROUTE;
      const { via } = getClientInfo(
        req,
        this.config.get<string>('CLOUDFRONT_ORIGIN_SECRET') || undefined,
      );
      const message = (res.locals as Record<string, unknown>)[
        ERROR_MESSAGE_LOCAL
      ];

      this.collector.record({
        method: req.method,
        route: routePath.slice(0, 255),
        path: (req.originalUrl ?? req.url).split('?')[0],
        statusCode: res.statusCode,
        via,
        durationMs,
        message: typeof message === 'string' ? message : null,
        at,
      });
    });
    next();
  }
}
