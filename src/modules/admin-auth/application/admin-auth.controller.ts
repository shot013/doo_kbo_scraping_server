import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { getClientInfo } from '../../../common/http/client-info';
import { AdminAuthGuard } from './admin-auth.guard';
import { AdminAuthService } from './admin-auth.service';
import type { AdminLoginResult } from './admin-auth.service';
import type { AdminLoginDto } from './dto/admin-login.dto';

@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly authService: AdminAuthService) {}

  @Post('login')
  @HttpCode(200)
  login(
    @Body() body: AdminLoginDto | undefined,
    @Req() req: Request,
  ): AdminLoginResult {
    const username = body?.username;
    const password = body?.password;
    if (typeof username !== 'string' || typeof password !== 'string') {
      throw new BadRequestException('username and password are required');
    }
    const { ip } = getClientInfo(req, this.authService.originSecret());
    return this.authService.login(username, password, ip);
  }

  @Get('me')
  @UseGuards(AdminAuthGuard)
  me(@Req() req: Request): { username: string } {
    const auth = req.headers.authorization ?? '';
    const username = auth.startsWith('Bearer ')
      ? this.authService.verifyToken(auth.slice(7).trim())
      : null;
    return { username: username ?? 'ops-key' };
  }
}
