import { extractModelAnswer } from './sql-guard';

describe('extractModelAnswer', () => {
  it('reads a sql block and drops the trailing semicolon', () => {
    expect(
      extractModelAnswer('```sql\nSELECT player_name FROM players;\n```'),
    ).toEqual({ kind: 'sql', sql: 'SELECT player_name FROM players' });
  });

  it('reads tokens', () => {
    expect(extractModelAnswer('OUT_OF_SCOPE').kind).toBe('OUT_OF_SCOPE');
    expect(extractModelAnswer('NO_RECORD\n').kind).toBe('NO_RECORD');
  });

  it('accepts a bare SELECT, CTE names and keywords inside literals', () => {
    expect(
      extractModelAnswer('WITH t AS (SELECT * FROM games) SELECT * FROM t')
        .kind,
    ).toBe('sql');
    expect(
      extractModelAnswer("SELECT * FROM players WHERE name = 'update; drop'")
        .kind,
    ).toBe('sql');
  });

  it.each([
    ['```sql\nDELETE FROM players\n```', 'not a SELECT'],
    ['```sql\nSELECT 1; DROP TABLE players\n```', 'multiple statements'],
    ['SELECT * FROM app_events', 'table not allowed: app_events'],
    [
      'SELECT * FROM "ask_record_questions"',
      'table not allowed: ask_record_questions',
    ],
    [
      'SELECT * FROM pg_catalog.pg_roles',
      'table not allowed: pg_catalog.pg_roles',
    ],
    [
      'WITH x AS (UPDATE players SET name = 1 RETURNING *) SELECT * FROM x',
      'forbidden keyword',
    ],
    ['SELECT * INTO copy_of FROM players', 'forbidden keyword'],
    ["SELECT set_config('role', 'postgres', false)", 'forbidden function'],
    ['SELECT pg_sleep(10)', 'forbidden function'],
    ['오스틴은 41개예요', 'no sql block or token'],
  ])('rejects %s', (raw, reason) => {
    expect(extractModelAnswer(raw)).toEqual({ kind: 'invalid', reason });
  });

  it('rejects very long sql', () => {
    const sql = `SELECT * FROM players WHERE name IN (${"'a',".repeat(600)}'b')`;
    expect(extractModelAnswer(sql)).toEqual({
      kind: 'invalid',
      reason: 'too long',
    });
  });
});
