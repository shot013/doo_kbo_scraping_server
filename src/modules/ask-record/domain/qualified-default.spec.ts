import { applyQualifiedDefault } from './qualified-default';

describe('applyQualifiedDefault', () => {
  it('adds the qualified filter to a rate leaderboard, keeping OR together', () => {
    expect(
      applyQualifiedDefault(
        "SELECT player_name, era FROM season_pitching_stats WHERE season_year = 2026 OR team_code = 'OB' ORDER BY era LIMIT 5",
        '평균자책점 낮은 투수 5명',
      ),
    ).toBe(
      "SELECT player_name, era FROM season_pitching_stats WHERE qualified = true AND (season_year = 2026 OR team_code = 'OB') ORDER BY era LIMIT 5",
    );
  });

  it('still adds it when the question says league-wide', () => {
    expect(
      applyQualifiedDefault(
        'SELECT player_name, batting_average FROM season_batting_stats WHERE season_year = 2026 ORDER BY batting_average DESC LIMIT 5',
        '리그 전체 타율 상위 5명',
      ),
    ).toContain('qualified = true');
  });

  it('adds a WHERE when there is none', () => {
    expect(
      applyQualifiedDefault(
        'SELECT player_name, ops FROM season_batting_stats ORDER BY ops DESC LIMIT 3',
        'OPS 상위 3명',
      ),
    ).toBe(
      'SELECT player_name, ops FROM season_batting_stats WHERE qualified = true ORDER BY ops DESC LIMIT 3',
    );
  });

  it.each([
    [
      'the user sets their own threshold',
      'SELECT player_name, era FROM season_pitching_stats WHERE season_year = 2026 AND innings_pitched >= 30 ORDER BY era LIMIT 5',
      '30이닝 이상 평균자책점 상위 5명',
    ],
    [
      'the threshold is inside parentheses',
      'SELECT player_name, era FROM season_pitching_stats WHERE season_year = 2026 AND (innings_pitched >= 30) ORDER BY era LIMIT 5',
      '30이닝 이상 평균자책점 상위 5명',
    ],
    [
      'a block comment',
      'SELECT player_name, era FROM season_pitching_stats /* where */ ORDER BY era LIMIT 5',
      'x',
    ],
    [
      'a line comment could swallow the rest',
      'SELECT player_name, era FROM season_pitching_stats WHERE season_year = 2026 -- 올해\nORDER BY era LIMIT 5',
      'x',
    ],
    [
      'two tables with aliases',
      'SELECT p.player_name, p.era FROM season_pitching_stats p, season_batting_stats b WHERE p.player_name = b.player_name ORDER BY p.era LIMIT 3',
      'x',
    ],
    [
      'the user asks for everyone',
      'SELECT player_name, ops FROM season_batting_stats ORDER BY ops DESC LIMIT 3',
      '규정 상관없이 OPS 상위 3명',
    ],
    [
      'qualified is already there',
      'SELECT player_name, era FROM season_pitching_stats WHERE qualified ORDER BY era LIMIT 3',
      'x',
    ],
    [
      'a counting stat',
      'SELECT player_name, home_runs FROM season_batting_stats ORDER BY home_runs DESC LIMIT 3',
      'x',
    ],
    [
      'no LIMIT',
      'SELECT player_name, era FROM season_pitching_stats ORDER BY era',
      'x',
    ],
    [
      'another table',
      'SELECT team_name, era FROM standings ORDER BY era LIMIT 3',
      'x',
    ],
    [
      'GROUP BY',
      'SELECT team_name, avg(era) FROM season_pitching_stats GROUP BY team_name ORDER BY avg LIMIT 3',
      'x',
    ],
  ])('leaves it alone when %s', (_, sql, question) => {
    expect(applyQualifiedDefault(sql, question)).toBe(sql);
  });
});
