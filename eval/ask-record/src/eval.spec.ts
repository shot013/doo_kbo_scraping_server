import { compareResults } from './compare';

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
