import { MigrationInterface, QueryRunner } from 'typeorm';

/*
 * 앱이 호출한 적 없는 action_logs를 앱 지표 원본(app_events)으로 넓히고,
 * 1시간 집계(app_event_metrics)와 날짜별 설치(app_daily_installs)를 만든다.
 * 옛 행이 있어도 지우지 않도록 새 열은 null을 허용하고 name은 route로 채운다.
 */
export class ExtendActionLogsToAppEvents1789100000000
  implements MigrationInterface
{
  name = 'ExtendActionLogsToAppEvents1789100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_action_logs_route"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_action_logs_user_id_occurred_at"`,
    );
    await queryRunner.query(`ALTER TABLE "action_logs" RENAME TO "app_events"`);
    await queryRunner.query(
      `ALTER TABLE "app_events" RENAME CONSTRAINT "PK_action_logs" TO "PK_app_events"`,
    );
    await queryRunner.query(
      `ALTER SEQUENCE "action_logs_id_seq" RENAME TO "app_events_id_seq"`,
    );
    await queryRunner.query(`ALTER TABLE "app_events" DROP COLUMN "user_id"`);
    await queryRunner.query(`
      ALTER TABLE "app_events"
        ADD "event_id" uuid,
        ADD "event_type" character varying(16) NOT NULL DEFAULT 'screen',
        ADD "name" character varying(100),
        ADD "install_id" uuid,
        ADD "session_id" uuid,
        ADD "app_version" character varying(32)
    `);
    await queryRunner.query(
      `UPDATE "app_events" SET "name" = left("route", 100)`,
    );
    await queryRunner.query(`
      ALTER TABLE "app_events"
        ALTER COLUMN "name" SET NOT NULL,
        ALTER COLUMN "event_type" DROP DEFAULT,
        ALTER COLUMN "route" DROP NOT NULL,
        ALTER COLUMN "os_version" TYPE character varying(64)
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_app_events_event_id" ON "app_events" ("event_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_app_events_occurred_at" ON "app_events" ("occurred_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_app_events_event_type_occurred_at" ON "app_events" ("event_type", "occurred_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "app_event_metrics" (
        "id" SERIAL NOT NULL,
        "bucket_start" TIMESTAMP WITH TIME ZONE NOT NULL,
        "bucket_minutes" smallint NOT NULL,
        "event_type" character varying(16) NOT NULL,
        "name" character varying(100) NOT NULL,
        "route" character varying(255) NOT NULL,
        "previous_route" character varying(255) NOT NULL,
        "app_version" character varying(32) NOT NULL,
        "platform" character varying(16) NOT NULL,
        "event_count" integer NOT NULL,
        CONSTRAINT "PK_app_event_metrics" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_app_event_metrics_bucket" ON "app_event_metrics" ("bucket_start", "bucket_minutes", "event_type", "name", "route", "previous_route", "app_version", "platform")`,
    );

    await queryRunner.query(`
      CREATE TABLE "app_daily_installs" (
        "day" date NOT NULL,
        "install_id" uuid NOT NULL,
        "app_version" character varying(32) NOT NULL,
        "platform" character varying(16) NOT NULL,
        "os_version" character varying(64),
        CONSTRAINT "PK_app_daily_installs" PRIMARY KEY ("day", "install_id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_app_daily_installs_install_id_day" ON "app_daily_installs" ("install_id", "day")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_app_daily_installs_install_id_day"`,
    );
    await queryRunner.query(`DROP TABLE "app_daily_installs"`);
    await queryRunner.query(
      `DROP INDEX "public"."UQ_app_event_metrics_bucket"`,
    );
    await queryRunner.query(`DROP TABLE "app_event_metrics"`);

    await queryRunner.query(
      `DROP INDEX "public"."IDX_app_events_event_type_occurred_at"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_app_events_occurred_at"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_app_events_event_id"`);
    await queryRunner.query(
      `DELETE FROM "app_events" WHERE "route" IS NULL`,
    );
    await queryRunner.query(`
      ALTER TABLE "app_events"
        ALTER COLUMN "os_version" TYPE character varying(32),
        ALTER COLUMN "route" SET NOT NULL,
        DROP COLUMN "app_version",
        DROP COLUMN "session_id",
        DROP COLUMN "install_id",
        DROP COLUMN "name",
        DROP COLUMN "event_type",
        DROP COLUMN "event_id",
        ADD "user_id" character varying(64)
    `);
    await queryRunner.query(
      `ALTER SEQUENCE "app_events_id_seq" RENAME TO "action_logs_id_seq"`,
    );
    await queryRunner.query(
      `ALTER TABLE "app_events" RENAME CONSTRAINT "PK_app_events" TO "PK_action_logs"`,
    );
    await queryRunner.query(`ALTER TABLE "app_events" RENAME TO "action_logs"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_action_logs_user_id_occurred_at" ON "action_logs" ("user_id", "occurred_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_action_logs_route" ON "action_logs" ("route")`,
    );
  }
}
