import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { DbMetricsModule } from '../db-metrics/db-metrics.module';
import { ScrapeSourceHealthModule } from '../scrape-source-health/scrape-source-health.module';
import { ServerMetricsModule } from '../server-metrics/server-metrics.module';
import { AdminDbMetricsController } from './application/admin-db-metrics.controller';
import { AdminMetricsController } from './application/admin-metrics.controller';
import { AdminMetricsService } from './application/admin-metrics.service';

@Module({
  imports: [
    AdminAuthModule,
    ServerMetricsModule,
    ScrapeSourceHealthModule,
    DbMetricsModule,
  ],
  controllers: [AdminMetricsController, AdminDbMetricsController],
  providers: [AdminMetricsService],
})
export class AdminMetricsModule {}
