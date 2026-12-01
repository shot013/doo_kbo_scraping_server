import { MigrationInterface, QueryRunner } from 'typeorm';

/** KBO 선수 이동 현황 원본 공시 (KAN-113): 전력 보강 현황의 원천 데이터. */
export class CreatePlayerTransactions1789300000000 implements MigrationInterface {
  name = 'CreatePlayerTransactions1789300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "player_transactions" (
        "id" SERIAL NOT NULL,
        "announced_on" date NOT NULL,
        "category_code" smallint NOT NULL,
        "category_name" character varying(30) NOT NULL,
        "team_code" character varying(4) NOT NULL,
        "player_name" character varying(40) NOT NULL,
        "position" character varying(20) NOT NULL DEFAULT '',
        "note" character varying(100) NOT NULL DEFAULT '',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_658f64e44283ced56c09ca7a8cc" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_player_transactions_row" ON "player_transactions" ("announced_on", "category_code", "team_code", "player_name", "position")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_player_transactions_row"`);
    await queryRunner.query(`DROP TABLE "player_transactions"`);
  }
}
