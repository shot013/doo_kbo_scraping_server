import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { AppMetricsModule } from '../app-metrics/app-metrics.module';
import { AskRecordModule } from '../ask-record/ask-record.module';
import { DbMetricsModule } from '../db-metrics/db-metrics.module';
import { ScrapeSourceHealthModule } from '../scrape-source-health/scrape-source-health.module';
import { ServerMetricsModule } from '../server-metrics/server-metrics.module';
import { AdminAppMetricsController } from './application/admin-app-metrics.controller';
import { AdminAskRecordController } from './application/admin-ask-record.controller';
import { AdminDbMetricsController } from './application/admin-db-metrics.controller';
import { AdminMetricsController } from './application/admin-metrics.controller';
import { AdminMetricsService } from './application/admin-metrics.service';

@Module({
  imports: [
    AdminAuthModule,
    ServerMetricsModule,
    ScrapeSourceHealthModule,
    DbMetricsModule,
    AppMetricsModule,
    AskRecordModule,
  ],
  controllers: [
    AdminMetricsController,
    AdminDbMetricsController,
    AdminAppMetricsController,
    AdminAskRecordController,
  ],
  providers: [AdminMetricsService],
})
export class AdminMetricsModule {}
