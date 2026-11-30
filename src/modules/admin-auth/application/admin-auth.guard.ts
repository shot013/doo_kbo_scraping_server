import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { AdminAuthService } from './admin-auth.service';

export const ADMIN_API_KEY_HEADER = 'x-admin-key';

/** 관리자 JWT(Bearer) 또는 서버 .env의 운영 키(X-Admin-Key)가 있어야 통과. */
@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(private readonly authService: AdminAuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();

    const apiKey = req.headers[ADMIN_API_KEY_HEADER];
    if (typeof apiKey === 'string' && apiKey.length > 0) {
      if (this.authService.verifyApiKey(apiKey)) return true;
      throw new UnauthorizedException('invalid admin key');
    }

    const auth = req.headers.authorization;
    if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
      if (this.authService.verifyToken(auth.slice(7).trim()) !== null) {
        return true;
      }
      throw new UnauthorizedException('invalid or expired token');
    }

    throw new UnauthorizedException('admin login required');
  }
}
