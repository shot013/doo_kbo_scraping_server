import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** 앱 이벤트 집계. bucket_minutes 60 = 1시간 구간(90일 보관), 1440 = 하루(KST) 구간. 빈 값은 ''. */
@Entity('app_event_metrics')
@Index(
  'UQ_app_event_metrics_bucket',
  [
    'bucketStart',
    'bucketMinutes',
    'eventType',
    'name',
    'route',
    'previousRoute',
    'appVersion',
    'platform',
  ],
  { unique: true },
)
export class AppEventMetricOrmEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'bucket_start', type: 'timestamptz' })
  bucketStart: Date;

  @Column({ name: 'bucket_minutes', type: 'smallint' })
  bucketMinutes: number;

  @Column({ name: 'event_type', type: 'varchar', length: 16 })
  eventType: string;

  @Column({ name: 'name', type: 'varchar', length: 100 })
  name: string;

  @Column({ name: 'route', type: 'varchar', length: 255 })
  route: string;

  @Column({ name: 'previous_route', type: 'varchar', length: 255 })
  previousRoute: string;

  @Column({ name: 'app_version', type: 'varchar', length: 32 })
  appVersion: string;

  @Column({ name: 'platform', type: 'varchar', length: 16 })
  platform: string;

  @Column({ name: 'event_count', type: 'integer' })
  eventCount: number;
}
