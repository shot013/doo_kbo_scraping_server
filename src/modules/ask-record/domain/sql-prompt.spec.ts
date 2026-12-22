import {
  buildRepairRequest,
  missingColumnHint,
  PROMPT_TABLE_COLUMNS,
  buildSqlSystemPrompt,
  REPAIR_ERROR_MAX_CHARS,
} from './sql-prompt';

describe('buildSqlSystemPrompt', () => {
  it('기준 시즌과 있는 시즌 목록을 지시문에 넣는다', () => {
    const prompt = buildSqlSystemPrompt(2027, [2026, 2027]);

    expect(prompt).toContain('"이번 시즌"이면 2027 시즌이다');
    expect(prompt).toContain('있는 시즌: 2026, 2027');
  });

  it('여는 여섯 표를 모두 설명한다', () => {
    const prompt = buildSqlSystemPrompt(2026, [2026]);

    for (const table of [
      'season_batting_stats',
      'season_pitching_stats',
      'standings',
      'games',
      'players',
      'player_moves',
    ]) {
      expect(prompt).toContain(`${table} — `);
    }
  });

  it('예시의 기록 없음 질문은 있는 시즌보다 앞선 해를 쓴다', () => {
    const prompt = buildSqlSystemPrompt(2027, [2026, 2027]);

    expect(prompt).toContain('2025년 타점왕 누구야?\nNO_RECORD');
  });

  it('예시 SQL은 기준 시즌으로 거른다', () => {
    const prompt = buildSqlSystemPrompt(2027, [2026, 2027]);

    expect(prompt).toContain('season_year = 2027');
    expect(prompt).not.toContain('season_year = 2026');
  });

  it('예시 SQL은 이름 열이나 집계 열로 시작한다', () => {
    const prompt = buildSqlSystemPrompt(2026, [2026]);
    const examples = prompt.slice(
      prompt.indexOf('# 예시'),
      prompt.indexOf('# 표'),
    );
    const selects = examples.match(/^SELECT .+$/gm) ?? [];

    expect(selects.length).toBeGreaterThanOrEqual(10);
    for (const sql of selects) {
      expect(sql).toMatch(
        /^SELECT (player_name, team_name|team_name|name|game_date|announced_on, player_name|count\(|sum\()/,
      );
    }
  });

  it('비교 질문 예시는 두 선수를 모두 돌려준다', () => {
    const prompt = buildSqlSystemPrompt(2026, [2026]);
    const comparison = prompt.match(/^SELECT .+ IN \(.+$/m)?.[0] ?? '';

    expect(comparison).toContain("IN ('최정', '노시환')");
    expect(comparison).not.toContain('LIMIT');
  });
});

describe('buildRepairRequest', () => {
  it('오류 문장을 한 줄로 붙이고 다시 답하라고 한다', () => {
    const text = buildRepairRequest('sql column "series"\n does not exist');

    expect(text).toContain('오류가 났다: sql column "series" does not exist');
    expect(text).toContain('출력 규칙대로 다시 답하라');
  });

  it('긴 오류 문장은 자른다', () => {
    const text = buildRepairRequest('x'.repeat(1000));

    expect(text).toContain('x'.repeat(REPAIR_ERROR_MAX_CHARS));
    expect(text).not.toContain('x'.repeat(REPAIR_ERROR_MAX_CHARS + 1));
  });

  it('없는 열 오류면 그 열이 있는 표를 덧붙인다', () => {
    const text = buildRepairRequest(
      'sql column "batting_average" does not exist',
      "SELECT name, team_name, batting_average FROM players WHERE name = '오스틴'",
    );

    expect(text.split('\n').slice(2)).toEqual([
      'batting_average 열은 season_batting_stats, standings 표에 있다. players 표에는 없다.',
      '선수 기록 표의 선수 이름 열은 player_name이다.',
    ]);
  });

  it('다른 오류에는 덧붙이지 않는다', () => {
    expect(
      buildRepairRequest('sql syntax error at or near "FROM"').split('\n'),
    ).toHaveLength(2);
  });
});

describe('missingColumnHint', () => {
  it('별칭이 붙은 열 오류도 읽는다', () => {
    expect(
      missingColumnHint(
        'sql column p.home_runs does not exist',
        'SELECT p.name, p.home_runs FROM players p',
      ),
    ).toBe(
      'home_runs 열은 season_batting_stats 표에 있다. players 표에는 없다.\n선수 기록 표의 선수 이름 열은 player_name이다.',
    );
  });

  it('조인한 표 중 그 열이 있는 표는 없다고 하지 않는다', () => {
    expect(
      missingColumnHint(
        'sql column "series" does not exist',
        'SELECT s.team_name FROM standings s JOIN games g ON g.home_team_code = s.team_code',
      ),
    ).toBe('series 열은 games 표에 있다. standings 표에는 없다.');
  });

  it('어느 표에도 없는 열이면 그렇게 알려 준다', () => {
    expect(missingColumnHint('sql column "salary" does not exist')).toBe(
      'salary 열은 어느 표에도 없다. 표 설명에 적힌 열 이름을 쓴다.',
    );
  });

  it('없는 열 오류가 아니면 null', () => {
    expect(missingColumnHint('table not allowed: app_events')).toBeNull();
  });

  it('표별 열은 모두 지시문의 표 설명에 적혀 있다', () => {
    const tables = buildSqlSystemPrompt(2026, [2026]).split('# 표')[1];
    for (const [table, columns] of Object.entries(PROMPT_TABLE_COLUMNS)) {
      const section = tables
        .split(/\n(?=[a-z_]+ — )/)
        .find((part) => part.startsWith(`${table} — `));
      expect(section).toBeDefined();
      for (const column of columns) {
        expect({
          table,
          column,
          found: new RegExp(`\\b${column}\\b`).test(section ?? ''),
        }).toEqual({ table, column, found: true });
      }
    }
  });
});
