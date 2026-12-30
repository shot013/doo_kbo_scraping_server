import { Column, Entity, PrimaryColumn } from 'typeorm';

/** AI 질문 채점. 질문이 90일 뒤 지워져도 남으므로 질문 글·설치 id를 담지 않고 외래 키도 두지 않는다. */
@Entity('ask_record_grades')
export class AskRecordGradeOrmEntity {
  @PrimaryColumn({ name: 'question_id', type: 'uuid' })
  questionId: string;

  @Column({ name: 'model', type: 'varchar', length: 64 })
  model: string;

  /** ANSWERED, OUT_OF_SCOPE, NO_RECORD */
  @Column({ name: 'status', type: 'varchar', length: 16 })
  status: string;

  /** CORRECT, WRONG, UNSURE */
  @Column({ name: 'grade', type: 'varchar', length: 8 })
  grade: string;

  /** 마지막으로 채점한 한국 날짜 */
  @Column({ name: 'graded_on', type: 'date' })
  gradedOn: string;
}
