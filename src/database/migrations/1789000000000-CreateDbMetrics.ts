import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 관리자 웹 DB 지표 (KAN-41): pg_stat_statements 확장과 쿼리별 1시간·하루 집계.
 * 확장은 postgres가 shared_preload_libraries=pg_stat_statements로 떠 있어야 값이 쌓인다
 * (docker-compose의 postgres command). 설정 전에 실행해도 확장 생성은 성공한다.
 */
export class CreateDbMetrics1789000000000 implements MigrationInterface {
  name = 'CreateDbMetrics1789000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE EXTENSION IF NOT EXISTS "pg_stat_statements"`,
    );
    await queryRunner.query(`
      CREATE TABLE "db_queries" (
        "query_id" bigint NOT NULL,
        "query" text NOT NULL,
        "first_seen_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "last_seen_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_db_queries" PRIMARY KEY ("query_id")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "db_query_metrics" (
        "id" SERIAL NOT NULL,
        "bucket_start" TIMESTAMP WITH TIME ZONE NOT NULL,
        "bucket_minutes" smallint NOT NULL,
        "query_id" bigint NOT NULL,
        "calls" bigint NOT NULL,
        "total_exec_ms" double precision NOT NULL,
        "max_exec_ms" double precision NOT NULL,
        "row_count" bigint NOT NULL,
        CONSTRAINT "PK_db_query_metrics" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_db_query_metrics_bucket" ON "db_query_metrics" ("bucket_start", "bucket_minutes", "query_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."UQ_db_query_metrics_bucket"`,
    );
    await queryRunner.query(`DROP TABLE "db_query_metrics"`);
    await queryRunner.query(`DROP TABLE "db_queries"`);
    await queryRunner.query(`DROP EXTENSION IF EXISTS "pg_stat_statements"`);
  }
}
