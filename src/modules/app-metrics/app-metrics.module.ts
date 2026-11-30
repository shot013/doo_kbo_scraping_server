import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppEventsController } from './application/app-events.controller';
import { AppEventsService } from './application/app-events.service';
import { AppMetricsCollector } from './application/app-metrics.collector';
import { AppMetricsRetention } from './application/app-metrics.retention';
import { AppMetricsService } from './application/app-metrics.service';
import { APP_METRICS_REPOSITORY } from './domain/repositories/app-metrics.repository';
import { AppDailyInstallOrmEntity } from './infrastructure/orm/app-daily-install.orm-entity';
import { AppEventMetricOrmEntity } from './infrastructure/orm/app-event-metric.orm-entity';
import { AppEventOrmEntity } from './infrastructure/orm/app-event.orm-entity';
import { AppMetricsRepositoryImpl } from './infrastructure/repositories/app-metrics.repository.impl';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AppEventOrmEntity,
      AppEventMetricOrmEntity,
      AppDailyInstallOrmEntity,
    ]),
  ],
  controllers: [AppEventsController],
  providers: [
    AppEventsService,
    AppMetricsCollector,
    AppMetricsRetention,
    AppMetricsService,
    { provide: APP_METRICS_REPOSITORY, useClass: AppMetricsRepositoryImpl },
  ],
  exports: [AppMetricsService],
})
export class AppMetricsModule {}
