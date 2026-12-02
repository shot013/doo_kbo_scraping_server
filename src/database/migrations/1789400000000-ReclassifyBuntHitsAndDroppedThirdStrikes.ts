import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 이미 저장된 타석 결과를 바뀐 분류 규칙(play-by-play.scraper.ts classifyResultText)에 맞춘다.
 * - "…번트안타": 분류되지 않아 안타·타수에서 빠져 있던 것을 1루타(타수 포함)로.
 * - "스트라이크 낫 아웃/낫아웃": 일반 아웃으로 들어가 있던 것을 삼진(타수 포함)으로.
 * 저장된 result_text만 보고 다시 매기므로 외부 사이트에 요청하지 않는다. 2026 정규시즌 기준
 * 번트안타 101건, 낫아웃 1,062건(2026-12-02 운영 조회).
 */
export class ReclassifyBuntHitsAndDroppedThirdStrikes1789400000000 implements MigrationInterface {
  name = 'ReclassifyBuntHitsAndDroppedThirdStrikes1789400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "plate_appearances"
      SET "result" = 'HIT', "hit_type" = 'SINGLE', "is_at_bat" = true
      WHERE "result_text" LIKE '%번트안타%' AND "result" <> 'HIT'
    `);
    await queryRunner.query(`
      UPDATE "plate_appearances"
      SET "result" = 'STRIKEOUT', "hit_type" = NULL, "is_at_bat" = true
      WHERE ("result_text" LIKE '%낫 아웃%' OR "result_text" LIKE '%낫아웃%')
        AND "result" <> 'STRIKEOUT'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 이전 규칙의 결과로 되돌린다: 번트안타는 미분류(실책·아웃·출루 문구면 타수), 낫아웃은 아웃(타수).
    await queryRunner.query(`
      UPDATE "plate_appearances"
      SET "result" = 'OTHER_OUT', "hit_type" = NULL,
        "is_at_bat" = ("result_text" LIKE '%실책%' OR "result_text" LIKE '%아웃%' OR "result_text" LIKE '%출루%')
      WHERE "result_text" LIKE '%번트안타%'
        AND "result_text" NOT LIKE '%루타%' AND "result_text" NOT LIKE '%내야안타%' AND "result_text" NOT LIKE '%홈런%'
    `);
    await queryRunner.query(`
      UPDATE "plate_appearances"
      SET "result" = 'OTHER_OUT', "hit_type" = NULL, "is_at_bat" = true
      WHERE ("result_text" LIKE '%낫 아웃%' OR "result_text" LIKE '%낫아웃%')
        AND "result_text" NOT LIKE '%삼진%'
    `);
  }
}
