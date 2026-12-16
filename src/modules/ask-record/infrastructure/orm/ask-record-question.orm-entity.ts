import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';

/** 기록 질문 기록, 90일 보관. 하루 횟수 제한과 관리자 지표가 이 표를 센다. 지시문에서 열지 않는 표다. */
@Entity('ask_record_questions')
@Index('IDX_ask_record_questions_created_at', ['createdAt'])
@Index('IDX_ask_record_questions_install_created_at', [
  'installId',
  'createdAt',
])
export class AskRecordQuestionOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'install_id', type: 'uuid' })
  installId: string;

  @Column({ name: 'question', type: 'varchar', length: 100 })
  question: string;

  /** PENDING(처리 중), ANSWERED, OUT_OF_SCOPE, NO_RECORD, ERROR */
  @Column({ name: 'status', type: 'varchar', length: 16, default: 'PENDING' })
  status: string;

  @Column({ name: 'sql', type: 'text', nullable: true })
  sql: string | null;

  @Column({ name: 'model', type: 'varchar', length: 64, nullable: true })
  model: string | null;

  @Column({ name: 'attempts', type: 'smallint', default: 0 })
  attempts: number;

  @Column({ name: 'row_count', type: 'smallint', nullable: true })
  rowCount: number | null;

  @Column({ name: 'answer', type: 'text', nullable: true })
  answer: string | null;

  @Column({ name: 'error', type: 'varchar', length: 255, nullable: true })
  error: string | null;

  @Column({ name: 'cached', type: 'boolean', default: false })
  cached: boolean;

  @Column({ name: 'latency_ms', type: 'integer', nullable: true })
  latencyMs: number | null;

  @Column({
    name: 'cost_usd',
    type: 'numeric',
    precision: 10,
    scale: 6,
    default: 0,
  })
  costUsd: string;

  /** GOOD, BAD */
  @Column({ name: 'rating', type: 'varchar', length: 8, nullable: true })
  rating: string | null;

  @Column({ name: 'rated_at', type: 'timestamptz', nullable: true })
  ratedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
