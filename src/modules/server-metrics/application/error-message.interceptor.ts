import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { Observable, catchError, throwError } from 'rxjs';
import { ERROR_MESSAGE_LOCAL } from './request-metrics.middleware';

/** 컨트롤러에서 던진 예외의 메시지를 응답 객체에 남겨 5xx 원본 기록에 쓴다. */
@Injectable()
export class ErrorMessageInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((err: unknown) => {
        if (context.getType() === 'http') {
          const res = context.switchToHttp().getResponse<Response>();
          const message =
            err instanceof Error ? `${err.name}: ${err.message}` : String(err);
          (res.locals as Record<string, unknown>)[ERROR_MESSAGE_LOCAL] =
            message;
        }
        return throwError(() => err);
      }),
    );
  }
}
