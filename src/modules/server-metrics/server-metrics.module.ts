import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ErrorMessageInterceptor } from './application/error-message.interceptor';
import { RequestMetricsCollector } from './application/request-metrics.collector';
import { RequestMetricsMiddleware } from './application/request-metrics.middleware';
import { ServerMetricsRetention } from './application/server-metrics.retention';
import { ServerMetricsService } from './application/server-metrics.service';
import { SERVER_METRICS_REPOSITORY } from './domain/repositories/server-metrics.repository';
import { RequestMetricOrmEntity } from './infrastructure/orm/request-metric.orm-entity';
import { ServerErrorLogOrmEntity } from './infrastructure/orm/server-error-log.orm-entity';
import { ServerMetricsRepositoryImpl } from './infrastructure/repositories/server-metrics.repository.impl';

@Module({
  imports: [
    TypeOrmModule.forFeature([RequestMetricOrmEntity, ServerErrorLogOrmEntity]),
  ],
  providers: [
    RequestMetricsCollector,
    ServerMetricsRetention,
    ServerMetricsService,
    { provide: APP_INTERCEPTOR, useClass: ErrorMessageInterceptor },
    {
      provide: SERVER_METRICS_REPOSITORY,
      useClass: ServerMetricsRepositoryImpl,
    },
  ],
  exports: [ServerMetricsService],
})
export class ServerMetricsModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestMetricsMiddleware).forRoutes('{*path}');
  }
}
