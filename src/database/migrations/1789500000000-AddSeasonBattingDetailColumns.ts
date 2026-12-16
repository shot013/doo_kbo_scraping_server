import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 시즌 타자 기록에 KBO 기록실 Basic2·주루 페이지 값을 더한다 (KAN-163, 기록 질문 선행).
 * 모두 null 허용이라 기존 행은 다음 수집 때 채워지고, 되돌리면 열만 지운다.
 */
export class AddSeasonBattingDetailColumns1789500000000 implements MigrationInterface {
  name = 'AddSeasonBattingDetailColumns1789500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "season_batting_stats"
        ADD COLUMN "walks" smallint,
        ADD COLUMN "intentional_walks" smallint,
        ADD COLUMN "hit_by_pitch" smallint,
        ADD COLUMN "strikeouts" smallint,
        ADD COLUMN "grounded_into_double_plays" smallint,
        ADD COLUMN "slugging_pct" numeric(5,3),
        ADD COLUMN "on_base_pct" numeric(4,3),
        ADD COLUMN "ops" numeric(5,3),
        ADD COLUMN "scoring_position_avg" numeric(4,3),
        ADD COLUMN "stolen_bases" smallint,
        ADD COLUMN "caught_stealing" smallint
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "season_batting_stats"
        DROP COLUMN "caught_stealing",
        DROP COLUMN "stolen_bases",
        DROP COLUMN "scoring_position_avg",
        DROP COLUMN "ops",
        DROP COLUMN "on_base_pct",
        DROP COLUMN "slugging_pct",
        DROP COLUMN "grounded_into_double_plays",
        DROP COLUMN "strikeouts",
        DROP COLUMN "hit_by_pitch",
        DROP COLUMN "intentional_walks",
        DROP COLUMN "walks"
    `);
  }
}
