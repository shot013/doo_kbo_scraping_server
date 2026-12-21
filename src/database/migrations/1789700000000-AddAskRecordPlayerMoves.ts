import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 기록 질문(KAN-167): 모델이 선수 이동 공시를 읽고, 선수 소속을 최근 이적까지 반영해 읽게 한다.
 *
 * - `ask_record.player_moves`: KBO 이동 공시(player_transactions)에 보낸 팀·받은 팀을 붙인 뷰.
 *   트레이드·보상선수·2차 드래프트는 비고("두산→KT")에서, FA 계약은 같은 선수의 가장 최근
 *   FA 자격취득 팀(550일 안, 같은 포지션 먼저. player-movement-rules의 findEligibility와 같은 기준)에서 보낸 팀을 읽는다.
 * - `ask_record.players`: KBO 선수 검색 명단(players)은 이적 공시 뒤 몇 주씩 옛 팀으로 남는다
 *   (2026-12 구자욱 FA 이적 16일째 삼성). 명단 팀에서 떠난 최근 1년 이적 공시가 있으면 그 팀으로 바꿔 보인다.
 *   이름과 보낸 팀이 함께 맞아야 바꾸므로 동명이인은 건드리지 않고, 명단이 따라잡으면 저절로 그만 바꾼다.
 *
 * `ask_record_reader`의 search_path를 ask_record 먼저로 두어 모델 SQL의 `players`가 이 뷰를 읽는다
 * (지시문과 시험 정답 SQL은 그대로). 뷰는 소유자 권한으로 원본 표를 읽으므로 원본 표 권한은 주지 않는다.
 * 두 뷰가 players·player_transactions 열에 기대므로, 그 열 형식을 바꾸는 마이그레이션은 뷰를 지웠다가 다시 만든다.
 */
export class AddAskRecordPlayerMoves1789700000000 implements MigrationInterface {
  name = 'AddAskRecordPlayerMoves1789700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE SCHEMA IF NOT EXISTS "ask_record"`);
    await queryRunner.query(`
      CREATE OR REPLACE VIEW ask_record.player_moves AS
      WITH teams (code, short_name, full_name) AS (
        VALUES ('LT','롯데','롯데 자이언츠'), ('OB','두산','두산 베어스'), ('SK','SSG','SSG 랜더스'),
               ('HT','KIA','KIA 타이거즈'), ('SS','삼성','삼성 라이온즈'), ('NC','NC','NC 다이노스'),
               ('KT','KT','kt wiz'), ('HH','한화','한화 이글스'), ('LG','LG','LG 트윈스'), ('WO','키움','키움 히어로즈')
      ),
      rows AS (
        SELECT t.*,
          CASE
            WHEN t.category_code IN (11, 12, 15, 16)
              THEN (SELECT f.code FROM teams f WHERE f.short_name = trim(substring(t.note FROM '([^,→]+)→[^,→]+$')))
            WHEN t.category_code = 13
              THEN (SELECT e.team_code FROM public.player_transactions e
                    WHERE e.category_code = 14 AND e.player_name = t.player_name
                      AND e.announced_on <= t.announced_on AND e.announced_on >= t.announced_on - 550
                    ORDER BY (e.position = t.position) DESC, e.announced_on DESC LIMIT 1)
          END AS from_code,
          CASE WHEN t.category_code IN (11, 12, 13, 15, 16, 17) THEN t.team_code END AS to_code
        FROM public.player_transactions t
      )
      SELECT r.announced_on, r.category_name AS move_type, r.player_name, r.position,
        r.team_code, tm.full_name AS team_name,
        r.from_code AS from_team_code, ft.full_name AS from_team_name,
        r.to_code AS to_team_code, tt.full_name AS to_team_name,
        r.note
      FROM rows r
      LEFT JOIN teams tm ON tm.code = r.team_code
      LEFT JOIN teams ft ON ft.code = r.from_code
      LEFT JOIN teams tt ON tt.code = r.to_code
    `);
    await queryRunner.query(`
      CREATE OR REPLACE VIEW ask_record.players AS
      SELECT p.id,
        coalesce(m.to_team_code, p.team_code) AS team_code,
        coalesce(m.to_team_name, p.team_name) AS team_name,
        p.name, p.position, p.back_number, p.birth_date, p.height_cm, p.weight_kg, p.school
      FROM public.players p
      LEFT JOIN LATERAL (
        SELECT mv.to_team_code, mv.to_team_name FROM ask_record.player_moves mv
        WHERE mv.player_name = p.name AND mv.from_team_code = p.team_code
          AND mv.to_team_code <> p.team_code AND mv.announced_on >= current_date - 365
        ORDER BY mv.announced_on DESC LIMIT 1
      ) m ON true
    `);
    await queryRunner.query(
      `GRANT USAGE ON SCHEMA "ask_record" TO ask_record_reader`,
    );
    await queryRunner.query(
      `GRANT SELECT ON "ask_record"."player_moves", "ask_record"."players" TO ask_record_reader`,
    );
    await queryRunner.query(
      `ALTER ROLE ask_record_reader SET search_path = ask_record, public`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER ROLE ask_record_reader RESET search_path`);
    await queryRunner.query(`DROP VIEW "ask_record"."players"`);
    await queryRunner.query(`DROP VIEW "ask_record"."player_moves"`);
    await queryRunner.query(`DROP SCHEMA "ask_record"`);
  }
}
