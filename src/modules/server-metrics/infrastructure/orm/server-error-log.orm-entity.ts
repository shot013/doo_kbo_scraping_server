import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** 5xx 응답 원본. 30일 보관. */
@Entity('server_error_logs')
@Index('IDX_server_error_logs_occurred_at', ['occurredAt'])
export class ServerErrorLogOrmEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'occurred_at', type: 'timestamptz' })
  occurredAt: Date;

  @Column({ name: 'method', type: 'varchar', length: 10 })
  method: string;

  @Column({ name: 'route', type: 'varchar', length: 255 })
  route: string;

  @Column({ name: 'path', type: 'varchar', length: 512 })
  path: string;

  @Column({ name: 'status_code', type: 'smallint' })
  statusCode: number;

  @Column({ name: 'message', type: 'text', nullable: true })
  message: string | null;

  @Column({ name: 'via', type: 'varchar', length: 16 })
  via: string;
}
