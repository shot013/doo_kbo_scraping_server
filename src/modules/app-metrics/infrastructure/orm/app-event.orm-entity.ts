import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** 앱 이벤트 원본, 90일 보관. 기존 action_logs를 넓힌 테이블이라 옛 행은 eventId 등이 비어 있다. */
@Entity('app_events')
@Index('UQ_app_events_event_id', ['eventId'], { unique: true })
@Index('IDX_app_events_occurred_at', ['occurredAt'])
@Index('IDX_app_events_event_type_occurred_at', ['eventType', 'occurredAt'])
export class AppEventOrmEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'event_id', type: 'uuid', nullable: true })
  eventId: string | null;

  @Column({ name: 'event_type', type: 'varchar', length: 16 })
  eventType: string;

  @Column({ name: 'name', type: 'varchar', length: 100 })
  name: string;

  @Column({ name: 'route', type: 'varchar', length: 255, nullable: true })
  route: string | null;

  @Column({
    name: 'previous_route',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  previousRoute: string | null;

  @Column({ name: 'params', type: 'jsonb', nullable: true })
  params: Record<string, unknown> | null;

  @Column({ name: 'install_id', type: 'uuid', nullable: true })
  installId: string | null;

  @Column({ name: 'session_id', type: 'uuid', nullable: true })
  sessionId: string | null;

  @Column({ name: 'app_version', type: 'varchar', length: 32, nullable: true })
  appVersion: string | null;

  @Column({ name: 'platform', type: 'varchar', length: 32, nullable: true })
  platform: string | null;

  @Column({ name: 'os_version', type: 'varchar', length: 64, nullable: true })
  osVersion: string | null;

  @Column({ name: 'occurred_at', type: 'timestamptz' })
  occurredAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
