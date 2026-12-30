import {
  answeredBasis,
  parseGradeRequest,
  rerunnableSql,
  rowCountThen,
} from './grading';

describe('grading rules', () => {
  const askedAt = new Date('2026-12-29T12:00:00Z');

  it('accepts only the three grades', () => {
    expect(parseGradeRequest({ grade: 'WRONG' })).toEqual({
      ok: true,
      value: 'WRONG',
    });
    for (const body of [null, undefined, 'WRONG', {}, { grade: 'wrong' }]) {
      expect(parseGradeRequest(body).ok).toBe(false);
    }
  });

  it('reads the basis from the answer that was shown', () => {
    const basis = (answer: string) =>
      answeredBasis({ status: 'ANSWERED', answer, sql: 'SELECT 1', askedAt });
    expect(basis('2025 정규시즌 기준으로 찾은 기록이에요.')).toBe(
      '2025 정규시즌 기준',
    );
    expect(basis('2026 시즌 기준으로 찾은 기록이에요.')).toBe('2026 시즌 기준');
    expect(basis('현재 명단 기준으로 찾은 기록이에요.')).toBe('현재 명단 기준');
  });

  it('falls back to the sql and the year the question was asked', () => {
    expect(
      answeredBasis({
        status: 'ANSWERED',
        answer: '선수 A가 가장 많아요.',
        sql: 'SELECT player_name FROM season_batting_stats',
        askedAt,
      }),
    ).toBe('2026 정규시즌 기준');
  });

  it('has no basis unless answered', () => {
    expect(
      answeredBasis({
        status: 'NO_RECORD',
        answer: null,
        sql: 'SELECT 1',
        askedAt,
      }),
    ).toBeNull();
  });

  it('counts "no record" as zero rows', () => {
    expect(rowCountThen({ status: 'NO_RECORD', rowCount: null })).toBe(0);
    expect(rowCountThen({ status: 'ANSWERED', rowCount: 3 })).toBe(3);
    expect(rowCountThen({ status: 'OUT_OF_SCOPE', rowCount: null })).toBeNull();
  });

  it('does not rerun the sql of a failed question', () => {
    const sql = 'SELECT 1';
    expect(rerunnableSql({ status: 'ERROR', sql })).toBeNull();
    expect(rerunnableSql({ status: 'ANSWERED', sql })).toBe(sql);
    expect(rerunnableSql({ status: 'NO_RECORD', sql })).toBe(sql);
  });
});
