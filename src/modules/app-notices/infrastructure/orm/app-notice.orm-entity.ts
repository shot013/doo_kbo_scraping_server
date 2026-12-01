import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { AppNoticeType } from '../../domain/entities/app-notice.entity';

@Entity('app_notices')
export class AppNoticeOrmEntity {
  @PrimaryGeneratedColumn()
  id: number;

  // 종류를 늘릴 때 enum 타입 변경 마이그레이션이 필요 없게 varchar로 둔다. 값은 domain에서 거른다.
  @Column({ name: 'type', type: 'varchar', length: 20 })
  type: AppNoticeType;

  @Column({ name: 'title', type: 'varchar', length: 30 })
  title: string;

  @Column({ name: 'message', type: 'varchar', length: 300 })
  message: string;

  @Column({ name: 'enabled', type: 'boolean', default: false })
  enabled: boolean;

  @Column({ name: 'starts_at', type: 'timestamptz', nullable: true })
  startsAt: Date | null;

  @Column({ name: 'ends_at', type: 'timestamptz', nullable: true })
  endsAt: Date | null;

  @Column({ name: 'min_version', type: 'varchar', length: 16, nullable: true })
  minVersion: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
