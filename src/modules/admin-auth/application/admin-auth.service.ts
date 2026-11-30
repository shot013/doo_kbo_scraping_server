import {
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'crypto';
import { verifyAdminPassword } from '../domain/admin-password';
import { signAdminToken, verifyAdminToken } from '../domain/admin-token';
import { LoginAttemptLimiter } from '../domain/login-attempt-limiter';

export interface AdminLoginResult {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}

const DEFAULT_TOKEN_TTL_SEC = 43200;

function safeEqual(a: string, b: string): boolean {
  // 길이가 달라도 비교 시간이 같도록 해시끼리 비교한다.
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

@Injectable()
export class AdminAuthService {
  private readonly limiter = new LoginAttemptLimiter({
    maxFailures: 5,
    windowMs: 10 * 60 * 1000,
    lockMs: 10 * 60 * 1000,
  });

  constructor(private readonly config: ConfigService) {}

  login(
    username: string,
    password: string,
    clientIp: string,
  ): AdminLoginResult {
    const { adminUsername, passwordHash, jwtSecret } = this.credentials();

    const locked = this.limiter.lockedFor(clientIp);
    if (locked > 0) {
      throw new HttpException(
        `too many failed attempts, retry in ${Math.ceil(locked / 1000)}s`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const usernameOk = safeEqual(username, adminUsername);
    const passwordOk = verifyAdminPassword(password, passwordHash);
    if (!usernameOk || !passwordOk) {
      this.limiter.recordFailure(clientIp);
      throw new UnauthorizedException('invalid username or password');
    }

    this.limiter.recordSuccess(clientIp);
    const ttl = this.tokenTtl();
    return {
      accessToken: signAdminToken(adminUsername, jwtSecret, ttl),
      tokenType: 'Bearer',
      expiresIn: ttl,
    };
  }

  /** Bearer 토큰이면 관리자 아이디, 아니면 null. */
  verifyToken(token: string): string | null {
    const secret = this.config.get<string>('ADMIN_JWT_SECRET');
    if (!secret) return null;
    return verifyAdminToken(token, secret)?.sub ?? null;
  }

  /** 런북의 서버 안 호출(백필 등)에 쓰는 운영 키. 설정되지 않았으면 항상 거부. */
  verifyApiKey(key: string): boolean {
    const expected = this.config.get<string>('ADMIN_API_KEY');
    if (!expected) return false;
    return safeEqual(key, expected);
  }

  originSecret(): string | undefined {
    return this.config.get<string>('CLOUDFRONT_ORIGIN_SECRET') || undefined;
  }

  private tokenTtl(): number {
    const raw = Number(this.config.get<string>('ADMIN_TOKEN_TTL_SEC'));
    return Number.isInteger(raw) && raw > 0 ? raw : DEFAULT_TOKEN_TTL_SEC;
  }

  private credentials(): {
    adminUsername: string;
    passwordHash: string;
    jwtSecret: string;
  } {
    const adminUsername = this.config.get<string>('ADMIN_USERNAME');
    const passwordHash = this.config.get<string>('ADMIN_PASSWORD_HASH');
    const jwtSecret = this.config.get<string>('ADMIN_JWT_SECRET');
    if (!adminUsername || !passwordHash || !jwtSecret) {
      throw new ServiceUnavailableException('admin account is not configured');
    }
    return { adminUsername, passwordHash, jwtSecret };
  }
}
