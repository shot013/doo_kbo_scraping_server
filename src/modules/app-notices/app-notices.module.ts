import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { AdminAppNoticesController } from './application/admin-app-notices.controller';
import { AppNoticesController } from './application/app-notices.controller';
import { AppNoticesService } from './application/app-notices.service';
import { APP_NOTICE_REPOSITORY } from './domain/repositories/app-notice.repository';
import { AppNoticeOrmEntity } from './infrastructure/orm/app-notice.orm-entity';
import { AppNoticeRepositoryImpl } from './infrastructure/repositories/app-notice.repository.impl';

/** 앱 진입을 막는 공지 (KAN-100): 앱 조회 API와 관리자 관리 API. */
@Module({
  imports: [TypeOrmModule.forFeature([AppNoticeOrmEntity]), AdminAuthModule],
  controllers: [AppNoticesController, AdminAppNoticesController],
  providers: [
    AppNoticesService,
    { provide: APP_NOTICE_REPOSITORY, useClass: AppNoticeRepositoryImpl },
  ],
})
export class AppNoticesModule {}
