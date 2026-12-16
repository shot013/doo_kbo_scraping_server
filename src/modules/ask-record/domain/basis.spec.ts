import { buildBasis } from './basis';

describe('buildBasis', () => {
  it('uses the season in the sql and marks season stats as regular season', () => {
    expect(
      buildBasis(
        'SELECT player_name FROM season_batting_stats WHERE season_year = 2026',
        2026,
      ),
    ).toBe('2026 정규시즌 기준');
  });

  it('marks games filtered to the regular season', () => {
    expect(
      buildBasis(
        "SELECT count(*) FROM games WHERE season_year = 2025 AND series = 'REGULAR'",
        2026,
      ),
    ).toBe('2025 정규시즌 기준');
  });

  it('reads the year from a date and falls back to the base season', () => {
    expect(
      buildBasis("SELECT * FROM games WHERE game_date = '2026-10-03'", 2027),
    ).toBe('2026 시즌 기준');
    expect(buildBasis('SELECT team_name FROM standings', 2026)).toBe(
      '2026 시즌 기준',
    );
  });

  it('uses the current roster for players only', () => {
    expect(buildBasis('SELECT name FROM players', 2026)).toBe('현재 명단 기준');
  });
});
