import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** 요청 지표 집계. bucket_minutes 60 = 1시간 구간(90일 보관), 1440 = 하루(KST) 구간. */
@Entity('request_metrics')
@Index(
  'UQ_request_metrics_bucket',
  ['bucketStart', 'bucketMinutes', 'method', 'route', 'statusCode', 'via'],
  { unique: true },
)
export class RequestMetricOrmEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'bucket_start', type: 'timestamptz' })
  bucketStart: Date;

  @Column({ name: 'bucket_minutes', type: 'smallint' })
  bucketMinutes: number;

  @Column({ name: 'method', type: 'varchar', length: 10 })
  method: string;

  @Column({ name: 'route', type: 'varchar', length: 255 })
  route: string;

  @Column({ name: 'status_code', type: 'smallint' })
  statusCode: number;

  @Column({ name: 'via', type: 'varchar', length: 16 })
  via: string;

  @Column({ name: 'request_count', type: 'integer' })
  requestCount: number;

  @Column({ name: 'total_duration_ms', type: 'bigint' })
  totalDurationMs: string;

  @Column({ name: 'max_duration_ms', type: 'integer' })
  maxDurationMs: number;

  @Column({ name: 'duration_buckets', type: 'integer', array: true })
  durationBuckets: number[];
}
