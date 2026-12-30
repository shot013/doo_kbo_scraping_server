import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * AI 질문 채점(KAN-187): 관리자가 매긴 맞음·틀림·모르겠음.
 * 질문 기록(ask_record_questions)은 90일 뒤 지우지만 채점은 남겨 모델별 오답률을 센다. 그래서 외래 키로
 * 잇지 않고, 질문 글·SQL·답·설치 id·사용자 평가는 담지 않는다. 읽기 전용 역할(ask_record_reader)에도 주지 않는다.
 * 되돌리면 채점이 모두 지워진다(배포 전 DB 백업에서만 되살릴 수 있다).
 */
export class CreateAskRecordGrades1789800000000 implements MigrationInterface {
  name = 'CreateAskRecordGrades1789800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "ask_record_grades" (
        "question_id" uuid NOT NULL,
        "model" character varying(64) NOT NULL,
        "status" character varying(16) NOT NULL,
        "grade" character varying(8) NOT NULL,
        "graded_on" date NOT NULL,
        CONSTRAINT "PK_ask_record_grades" PRIMARY KEY ("question_id")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "ask_record_grades"`);
  }
}
