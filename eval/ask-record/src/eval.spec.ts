import { compareResults } from './compare';
import { extractAnswer } from './extract';

describe('extractAnswer', () => {
  it('reads a sql block', () => {
    expect(extractAnswer('```sql\nSELECT 1 FROM standings;\n```')).toEqual({
      kind: 'sql',
      sql: 'SELECT 1 FROM standings',
    });
  });

  it('reads tokens', () => {
    expect(extractAnswer('OUT_OF_SCOPE').kind).toBe('OUT_OF_SCOPE');
    expect(extractAnswer(' NO_RECORD\n').kind).toBe('NO_RECORD');
  });

  it('accepts a bare SELECT and CTE names', () => {
    expect(
      extractAnswer('WITH t AS (SELECT * FROM games) SELECT * FROM t').kind,
    ).toBe('sql');
  });

  it.each([
    ['```sql\nDELETE FROM players\n```', 'not a SELECT'],
    ['```sql\nSELECT 1; DROP TABLE players\n```', 'multiple statements'],
    ['```sql\nSELECT * FROM app_events\n```', 'table not allowed: app_events'],
    [
      '```sql\nSELECT * FROM pg_catalog.pg_user\n```',
      'table not allowed: pg_catalog.pg_user',
    ],
    [
      '```sql\nWITH x AS (UPDATE players SET name = 1 RETURNING *) SELECT * FROM x\n```',
      'forbidden keyword',
    ],
    ['오스틴은 41개예요', 'no sql block or token'],
  ])('rejects %s', (raw, reason) => {
    expect(extractAnswer(raw)).toEqual({ kind: 'invalid', reason });
  });

  it('ignores keywords inside string literals', () => {
    expect(
      extractAnswer("SELECT * FROM players WHERE name = 'update'").kind,
    ).toBe('sql');
  });
});

describe('compareResults', () => {
  const gold = [
    { player_name: '구자욱', avg: '0.371' },
    { player_name: '레이예스', avg: '0.363' },
  ];

  it('allows extra columns and different names', () => {
    const candidate = [
      { name: '구자욱', team: '삼성', batting_average: 0.371 },
      { name: '레이예스', team: '롯데', batting_average: 0.363 },
    ];
    expect(compareResults(gold, candidate, true).match).toBe(true);
  });

  it('checks order only when ordered', () => {
    const reversed = [...gold].reverse();
    expect(compareResults(gold, reversed, false).match).toBe(true);
    expect(compareResults(gold, reversed, true).match).toBe(false);
  });

  it('fails on row count or value mismatch', () => {
    expect(compareResults(gold, gold.slice(0, 1), false).reason).toBe(
      'row count 1 != 2',
    );
    expect(
      compareResults(
        gold,
        [gold[0], { player_name: '최원준', avg: '0.356' }],
        false,
      ).match,
    ).toBe(false);
  });
});
