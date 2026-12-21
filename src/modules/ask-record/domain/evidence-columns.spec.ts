import { completeEvidenceColumns } from './evidence-columns';

describe('completeEvidenceColumns', () => {
  it.each([
    [
      "SELECT back_number FROM players WHERE name = '김도영'",
      "SELECT name, team_name, back_number FROM players WHERE name = '김도영'",
    ],
    [
      "SELECT rank FROM standings WHERE season_year = 2026 AND team_code = 'SS'",
      "SELECT team_name, rank FROM standings WHERE season_year = 2026 AND team_code = 'SS'",
    ],
    [
      's.rbi FROM season_batting_stats s',
      'player_name, team_name, s.rbi FROM season_batting_stats s',
    ],
    [
      "SELECT to_team_name FROM player_moves WHERE player_name = '구자욱'",
      "SELECT announced_on, player_name, move_type, from_team_name, to_team_name FROM player_moves WHERE player_name = '구자욱'",
    ],
  ])('puts the missing name columns first: %s', (sql, expected) => {
    const input = sql.startsWith('SELECT') ? sql : `SELECT ${sql}`;
    const output = expected.startsWith('SELECT')
      ? expected
      : `SELECT ${expected}`;
    expect(completeEvidenceColumns(input)).toBe(output);
  });

  it('adds the ORDER BY column as the reason for the row', () => {
    expect(
      completeEvidenceColumns(
        'SELECT team_name FROM standings WHERE season_year = 2026 ORDER BY win_rate DESC LIMIT 1 OFFSET 4',
      ),
    ).toBe(
      'SELECT team_name, win_rate FROM standings WHERE season_year = 2026 ORDER BY win_rate DESC LIMIT 1 OFFSET 4',
    );
  });

  it('adds the column compared with max/min in the outer WHERE only', () => {
    expect(
      completeEvidenceColumns(
        'SELECT player_name FROM season_batting_stats WHERE season_year = 2026 AND hits = (SELECT max(hits) FROM season_batting_stats WHERE season_year = 2026)',
      ),
    ).toBe(
      'SELECT player_name, hits FROM season_batting_stats WHERE season_year = 2026 AND hits = (SELECT max(hits) FROM season_batting_stats WHERE season_year = 2026)',
    );
    // 하위 질의 안의 win_rate는 standings 열이라 games에 넣으면 실행 오류가 난다.
    expect(
      completeEvidenceColumns(
        'SELECT game_date, home_team_name, home_score, away_team_name, away_score FROM games WHERE home_team_code = (SELECT team_code FROM standings WHERE win_rate = (SELECT max(win_rate) FROM standings))',
      ),
    ).toBe(
      'SELECT game_date, home_team_name, home_score, away_team_name, away_score FROM games WHERE home_team_code = (SELECT team_code FROM standings WHERE win_rate = (SELECT max(win_rate) FROM standings))',
    );
  });

  it('keeps the order when the main name column is already there', () => {
    const sql =
      "SELECT player_name, rbi FROM season_batting_stats WHERE player_name IN ('최정', '노시환') ORDER BY rbi DESC";
    expect(completeEvidenceColumns(sql)).toBe(sql);
  });

  it('treats an alias as the column it names', () => {
    const sql =
      'SELECT name, back_number AS "등번호" FROM players ORDER BY back_number';
    expect(completeEvidenceColumns(sql)).toBe(sql);
  });

  it.each([
    'SELECT player_name, round(era, 2) AS era2 FROM season_pitching_stats WHERE season_year = 2026 ORDER BY era2 LIMIT 3',
    'SELECT player_name, hits::float / at_bats AS "ratio" FROM season_batting_stats ORDER BY "ratio" DESC LIMIT 1',
  ])('does not add an alias of an expression as a column: %s', (sql) => {
    expect(completeEvidenceColumns(sql)).toBe(sql);
  });

  it('keeps positions right after an emoji in a literal', () => {
    expect(
      completeEvidenceColumns(
        "SELECT player_name FROM season_batting_stats WHERE player_name = '😀' ORDER BY hits",
      ),
    ).toBe(
      "SELECT player_name, hits FROM season_batting_stats WHERE player_name = '😀' ORDER BY hits",
    );
  });

  it('moves the sort column right after the name columns', () => {
    expect(
      completeEvidenceColumns(
        'SELECT player_name, team_name, batting_average, home_runs, rbi, ops FROM season_batting_stats WHERE qualified = true ORDER BY ops DESC LIMIT 5',
      ),
    ).toBe(
      'SELECT player_name, team_name, ops, batting_average, home_runs, rbi FROM season_batting_stats WHERE qualified = true ORDER BY ops DESC LIMIT 5',
    );
  });

  it('puts a newly added sort column right after the name columns too', () => {
    expect(
      completeEvidenceColumns(
        'SELECT player_name, team_name, batting_average, home_runs FROM season_batting_stats ORDER BY ops DESC LIMIT 5',
      ),
    ).toBe(
      'SELECT player_name, team_name, ops, batting_average, home_runs FROM season_batting_stats ORDER BY ops DESC LIMIT 5',
    );
  });

  it('does not add the row id', () => {
    expect(
      completeEvidenceColumns(
        "SELECT game_date, home_team_name, home_score, away_team_name, away_score FROM games WHERE stadium = '잠실' ORDER BY id",
      ),
    ).toBe(
      "SELECT game_date, home_team_name, home_score, away_team_name, away_score FROM games WHERE stadium = '잠실' ORDER BY id",
    );
  });

  it.each([
    [
      'an aggregate',
      'SELECT count(*) AS "경기 수" FROM games WHERE season_year = 2026',
    ],
    ['GROUP BY', 'SELECT team_code FROM games GROUP BY team_code'],
    ['DISTINCT', 'SELECT DISTINCT stadium FROM games'],
    ['a star', 'SELECT * FROM players'],
    [
      'a JOIN',
      'SELECT a.stadium FROM games a JOIN standings b ON a.season_year = b.season_year',
    ],
    ['two tables', 'SELECT stadium FROM games, standings'],
    ['a CTE', 'WITH t AS (SELECT rank FROM standings) SELECT rank FROM t'],
    ['a subquery in FROM', 'SELECT rank FROM (SELECT rank FROM standings) t'],
    ['UNION', 'SELECT rank FROM standings UNION SELECT rank FROM standings'],
    [
      'a window function',
      'SELECT rank() OVER (ORDER BY win_rate) FROM standings',
    ],
    [
      'a line comment',
      "SELECT rank -- 순위\nFROM standings WHERE team_code = 'SS'",
    ],
    [
      'a positional ORDER BY',
      'SELECT rank FROM standings ORDER BY 1 DESC LIMIT 3',
    ],
    ['an unknown table', 'SELECT x FROM other_table'],
    ['a quoted FROM in a literal', 'SELECT \'from games\' AS "x"'],
  ])('leaves %s alone', (_, sql) => {
    expect(completeEvidenceColumns(sql)).toBe(sql);
  });
});
