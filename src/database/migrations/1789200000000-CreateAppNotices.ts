import { MigrationInterface, QueryRunner } from 'typeorm';

/** 앱 진입을 막는 공지 (KAN-100): 점검, 강제 업데이트, 그 외. */
export class CreateAppNotices1789200000000 implements MigrationInterface {
  name = 'CreateAppNotices1789200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "app_notices" (
        "id" SERIAL NOT NULL,
        "type" character varying(20) NOT NULL,
        "title" character varying(30) NOT NULL,
        "message" character varying(300) NOT NULL,
        "enabled" boolean NOT NULL DEFAULT false,
        "starts_at" TIMESTAMP WITH TIME ZONE,
        "ends_at" TIMESTAMP WITH TIME ZONE,
        "min_version" character varying(16),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_36b538cccda13774d7c9cf75530" PRIMARY KEY ("id")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "app_notices"`);
  }
}
