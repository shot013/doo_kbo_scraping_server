import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 기록 질문(KAN-164): 질문 기록 표와, 모델이 쓴 SQL을 실행할 읽기 전용 역할을 만든다.
 * 역할은 NOLOGIN으로 만들고 허용 표 5개의 SELECT만 준다. 로그인 비밀번호는 운영 서버 .env의
 * ASK_RECORD_DB_PASSWORD로 Admin Setup이 붙인다(scripts/admin-setup.sh). 이 표는 역할에 주지 않는다.
 */
export class CreateAskRecordQuestions1789600000000 implements MigrationInterface {
  name = 'CreateAskRecordQuestions1789600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "ask_record_questions" (
        "id" uuid NOT NULL,
        "install_id" uuid NOT NULL,
        "question" character varying(100) NOT NULL,
        "status" character varying(16) NOT NULL DEFAULT 'PENDING',
        "sql" text,
        "model" character varying(64),
        "attempts" smallint NOT NULL DEFAULT 0,
        "row_count" smallint,
        "answer" text,
        "error" character varying(255),
        "cached" boolean NOT NULL DEFAULT false,
        "latency_ms" integer,
        "cost_usd" numeric(10,6) NOT NULL DEFAULT 0,
        "rating" character varying(8),
        "rated_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ask_record_questions" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_ask_record_questions_created_at" ON "ask_record_questions" ("created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ask_record_questions_install_created_at" ON "ask_record_questions" ("install_id", "created_at")`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ask_record_reader') THEN
          CREATE ROLE ask_record_reader NOLOGIN;
        END IF;
      END
      $$
    `);
    await queryRunner.query(
      `GRANT CONNECT ON DATABASE "${await this.databaseName(queryRunner)}" TO ask_record_reader`,
    );
    await queryRunner.query(`GRANT USAGE ON SCHEMA public TO ask_record_reader`);
    await queryRunner.query(
      `GRANT SELECT ON "season_batting_stats", "season_pitching_stats", "standings", "games", "players" TO ask_record_reader`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `REVOKE ALL ON "season_batting_stats", "season_pitching_stats", "standings", "games", "players" FROM ask_record_reader`,
    );
    await queryRunner.query(`REVOKE USAGE ON SCHEMA public FROM ask_record_reader`);
    await queryRunner.query(
      `REVOKE CONNECT ON DATABASE "${await this.databaseName(queryRunner)}" FROM ask_record_reader`,
    );
    await queryRunner.query(`DROP ROLE IF EXISTS ask_record_reader`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ask_record_questions_install_created_at"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ask_record_questions_created_at"`,
    );
    await queryRunner.query(`DROP TABLE "ask_record_questions"`);
  }

  private async databaseName(queryRunner: QueryRunner): Promise<string> {
    const rows = (await queryRunner.query(
      'SELECT current_database() AS name',
    )) as { name: string }[];
    return rows[0].name;
  }
}
