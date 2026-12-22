import { completeEvidenceColumns } from './evidence-columns';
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

  it('adds it both inside and outside when the leader is picked by a max subquery', () => {
    expect(
      applyQualifiedDefault(
        'SELECT player_name, batting_average FROM season_batting_stats WHERE season_year = 2026 AND batting_average = (SELECT max(batting_average) FROM season_batting_stats WHERE season_year = 2026)',
        '올해 타율 1위 누구야?',
      ),
    ).toBe(
      'SELECT player_name, batting_average FROM season_batting_stats WHERE qualified = true AND season_year = 2026 AND batting_average = (SELECT max(batting_average) FROM season_batting_stats WHERE qualified = true AND (season_year = 2026))',
    );
  });

  it('handles a min subquery without its own WHERE and keeps the LIMIT', () => {
    expect(
      applyQualifiedDefault(
        "SELECT player_name, era FROM season_pitching_stats WHERE era = (SELECT min(era) FROM season_pitching_stats) AND team_code = 'LG' LIMIT 10",
        'x',
      ),
    ).toBe(
      "SELECT player_name, era FROM season_pitching_stats WHERE qualified = true AND era = (SELECT min(era) FROM season_pitching_stats WHERE qualified = true) AND team_code = 'LG' LIMIT 10",
    );
  });

  it('lets the evidence step still find the rate column', () => {
    const filled = applyQualifiedDefault(
      'SELECT player_name FROM season_pitching_stats WHERE season_year = 2026 AND era = (SELECT min(era) FROM season_pitching_stats WHERE season_year = 2026)',
      'x',
    );
    expect(completeEvidenceColumns(filled)).toMatch(
      /^SELECT player_name, .*\bera\b.* FROM/,
    );
  });

  it('leaves a trailing FETCH FIRST as it is', () => {
    expect(
      applyQualifiedDefault(
        'SELECT player_name, era FROM season_pitching_stats WHERE era = (SELECT min(era) FROM season_pitching_stats) FETCH FIRST 10 ROWS ONLY',
        'x',
      ),
    ).toBe(
      'SELECT player_name, era FROM season_pitching_stats WHERE qualified = true AND era = (SELECT min(era) FROM season_pitching_stats WHERE qualified = true) FETCH FIRST 10 ROWS ONLY',
    );
  });

  it('still handles a rate leaderboard whose season comes from a subquery', () => {
    expect(
      applyQualifiedDefault(
        'SELECT player_name, era FROM season_pitching_stats WHERE season_year = (SELECT max(season_year) FROM season_pitching_stats) ORDER BY era LIMIT 5',
        'x',
      ),
    ).toContain('WHERE qualified = true AND (season_year =');
  });

  it.each([
    [
      'the team comes from a named player',
      "SELECT player_name, era FROM season_pitching_stats WHERE team_name = (SELECT team_name FROM season_pitching_stats WHERE player_name = '양현종') ORDER BY era LIMIT 5",
    ],
    [
      'the rate is compared with an average',
      'SELECT player_name, ops FROM season_batting_stats WHERE ops >= (SELECT avg(ops) FROM season_batting_stats) ORDER BY ops DESC LIMIT 5',
    ],
  ])('still adds it to a leaderboard when %s', (_, sql) => {
    expect(applyQualifiedDefault(sql, 'x')).toContain(
      'WHERE qualified = true AND (',
    );
  });

  it.each([
    [
      'a counting stat subquery',
      'SELECT player_name, home_runs FROM season_batting_stats WHERE home_runs = (SELECT max(home_runs) FROM season_batting_stats)',
      'x',
    ],
    [
      'the subquery reads another table',
      'SELECT player_name, era FROM season_pitching_stats WHERE era = (SELECT min(era) FROM standings)',
      'x',
    ],
    [
      'the subquery has its own threshold',
      'SELECT player_name, era FROM season_pitching_stats WHERE era = (SELECT min(era) FROM season_pitching_stats WHERE innings_pitched >= 30)',
      'x',
    ],
    [
      'the subquery ends with LIMIT',
      'SELECT player_name, era FROM season_pitching_stats WHERE era = (SELECT min(era) FROM season_pitching_stats WHERE season_year = 2026 LIMIT 1)',
      'x',
    ],
    [
      'the subquery ends with a comment',
      'SELECT player_name, era FROM season_pitching_stats WHERE era = (SELECT min(era) FROM season_pitching_stats WHERE season_year = 2026 -- 올해\n)',
      'x',
    ],
    [
      'the extreme sits in a deeper subquery',
      'SELECT player_name, home_runs FROM season_batting_stats WHERE season_year = 2026 AND player_name = (SELECT player_name FROM season_batting_stats WHERE season_year = 2025 AND batting_average = (SELECT max(batting_average) FROM season_batting_stats WHERE season_year = 2025))',
      'x',
    ],
    [
      'OR also picks a named player',
      "SELECT player_name, era FROM season_pitching_stats WHERE era = (SELECT min(era) FROM season_pitching_stats) OR player_name = '양현종'",
      'x',
    ],
    [
      'an aliased subquery is followed by ORDER BY and LIMIT',
      'SELECT player_name, era FROM season_pitching_stats WHERE era = (SELECT min(s.era) FROM season_pitching_stats s) ORDER BY era LIMIT 1',
      'x',
    ],
    [
      'the subquery condition has parentheses',
      "SELECT player_name, era FROM season_pitching_stats WHERE era = (SELECT min(era) FROM season_pitching_stats WHERE team_code IN ('LG','OB')) ORDER BY era LIMIT 1",
      'x',
    ],
    [
      'the subquery is in ORDER BY',
      'SELECT player_name, era FROM season_pitching_stats WHERE season_year = 2026 ORDER BY era = (SELECT min(era) FROM season_pitching_stats WHERE season_year = 2026) DESC LIMIT 1',
      'x',
    ],
    [
      'a closing parenthesis is inside quotes',
      "SELECT player_name, era FROM season_pitching_stats WHERE era = (SELECT min(era) FROM season_pitching_stats WHERE team_name <> 'A)')",
      'x',
    ],
    [
      'it asks about relievers',
      'SELECT player_name, era FROM season_pitching_stats WHERE saves > 5 AND era = (SELECT min(era) FROM season_pitching_stats WHERE saves > 5)',
      'x',
    ],
    [
      'the user asks for everyone with a subquery',
      'SELECT player_name, ops FROM season_batting_stats WHERE ops = (SELECT max(ops) FROM season_batting_stats)',
      '규정 상관없이 OPS 1위',
    ],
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
