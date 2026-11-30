import { Module } from '@nestjs/common';
import { AdminAuthController } from './application/admin-auth.controller';
import { AdminAuthGuard } from './application/admin-auth.guard';
import { AdminAuthService } from './application/admin-auth.service';

@Module({
  controllers: [AdminAuthController],
  providers: [AdminAuthService, AdminAuthGuard],
  exports: [AdminAuthService, AdminAuthGuard],
})
export class AdminAuthModule {}
