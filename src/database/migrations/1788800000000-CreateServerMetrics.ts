import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 관리자 웹 서버 지표 (KAN-40): 요청 집계(5분·하루 구간)와 5xx 원본.
 * 스크래핑 지표를 기간으로 집계하기 위해 scrape_source_health.scraped_at 인덱스도 추가한다.
 */
export class CreateServerMetrics1788800000000 implements MigrationInterface {
  name = 'CreateServerMetrics1788800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "request_metrics" (
        "id" SERIAL NOT NULL,
        "bucket_start" TIMESTAMP WITH TIME ZONE NOT NULL,
        "bucket_minutes" smallint NOT NULL,
        "method" character varying(10) NOT NULL,
        "route" character varying(255) NOT NULL,
        "status_code" smallint NOT NULL,
        "via" character varying(16) NOT NULL,
        "request_count" integer NOT NULL,
        "total_duration_ms" bigint NOT NULL,
        "max_duration_ms" integer NOT NULL,
        "duration_buckets" integer array NOT NULL,
        CONSTRAINT "PK_request_metrics" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_request_metrics_bucket" ON "request_metrics" ("bucket_start", "bucket_minutes", "method", "route", "status_code", "via")`,
    );
    await queryRunner.query(`
      CREATE TABLE "server_error_logs" (
        "id" SERIAL NOT NULL,
        "occurred_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "method" character varying(10) NOT NULL,
        "route" character varying(255) NOT NULL,
        "path" character varying(512) NOT NULL,
        "status_code" smallint NOT NULL,
        "message" text,
        "via" character varying(16) NOT NULL,
        CONSTRAINT "PK_server_error_logs" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_server_error_logs_occurred_at" ON "server_error_logs" ("occurred_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_scrape_source_health_scraped_at" ON "scrape_source_health" ("scraped_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_scrape_source_health_scraped_at"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_server_error_logs_occurred_at"`,
    );
    await queryRunner.query(`DROP TABLE "server_error_logs"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_request_metrics_bucket"`);
    await queryRunner.query(`DROP TABLE "request_metrics"`);
  }
}
