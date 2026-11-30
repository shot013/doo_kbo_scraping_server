import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** 쿼리 지표 집계. bucket_minutes 60 = 1시간 구간(30일 보관), 1440 = 하루(KST) 구간. */
@Entity('db_query_metrics')
@Index(
  'UQ_db_query_metrics_bucket',
  ['bucketStart', 'bucketMinutes', 'queryId'],
  {
    unique: true,
  },
)
export class DbQueryMetricOrmEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'bucket_start', type: 'timestamptz' })
  bucketStart: Date;

  @Column({ name: 'bucket_minutes', type: 'smallint' })
  bucketMinutes: number;

  @Column({ name: 'query_id', type: 'bigint' })
  queryId: string;

  @Column({ name: 'calls', type: 'bigint' })
  calls: string;

  @Column({ name: 'total_exec_ms', type: 'double precision' })
  totalExecMs: number;

  @Column({ name: 'max_exec_ms', type: 'double precision' })
  maxExecMs: number;

  @Column({ name: 'row_count', type: 'bigint' })
  rowCount: string;
}
