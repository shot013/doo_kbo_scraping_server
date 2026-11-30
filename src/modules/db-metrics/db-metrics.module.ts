import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DbMetricsCollector } from './application/db-metrics.collector';
import { DbMetricsRetention } from './application/db-metrics.retention';
import { DbMetricsService } from './application/db-metrics.service';
import { DB_METRICS_REPOSITORY } from './domain/repositories/db-metrics.repository';
import { DbQueryMetricOrmEntity } from './infrastructure/orm/db-query-metric.orm-entity';
import { DbQueryOrmEntity } from './infrastructure/orm/db-query.orm-entity';
import { DbMetricsRepositoryImpl } from './infrastructure/repositories/db-metrics.repository.impl';

@Module({
  imports: [
    TypeOrmModule.forFeature([DbQueryOrmEntity, DbQueryMetricOrmEntity]),
  ],
  providers: [
    DbMetricsCollector,
    DbMetricsRetention,
    DbMetricsService,
    { provide: DB_METRICS_REPOSITORY, useClass: DbMetricsRepositoryImpl },
  ],
  exports: [DbMetricsService],
})
export class DbMetricsModule {}
