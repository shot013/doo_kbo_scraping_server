import { buildSqlSystemPrompt } from './sql-prompt';

describe('buildSqlSystemPrompt', () => {
  it('기준 시즌과 있는 시즌 목록을 지시문에 넣는다', () => {
    const prompt = buildSqlSystemPrompt(2027, [2026, 2027]);

    expect(prompt).toContain('"이번 시즌"이면 2027 시즌이다');
    expect(prompt).toContain('있는 시즌: 2026, 2027');
  });

  it('여는 다섯 표를 모두 설명한다', () => {
    const prompt = buildSqlSystemPrompt(2026, [2026]);

    for (const table of [
      'season_batting_stats',
      'season_pitching_stats',
      'standings',
      'games',
      'players',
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
        /^SELECT (player_name, team_name|team_name|name|game_date|count\(|sum\()/,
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
