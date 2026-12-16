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
});
