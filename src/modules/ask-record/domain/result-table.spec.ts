import {
  columnLabel,
  formatInnings,
  isEmptyResult,
  RawResult,
  toResultTable,
} from './result-table';

const VARCHAR = 1043;
const INT2 = 21;
const INT8 = 20;
const NUMERIC = 1700;

describe('toResultTable', () => {
  it('labels columns and converts values by type', () => {
    const raw: RawResult = {
      fields: [
        { name: 'player_name', typeId: VARCHAR },
        { name: 'home_runs', typeId: INT2 },
        { name: 'batting_average', typeId: NUMERIC },
        { name: 'position', typeId: 16384 },
        { name: 'innings_pitched', typeId: VARCHAR },
      ],
      rows: [['오스틴', '41', '0.331', 'INFIELDER', '160.1']],
    };
    expect(toResultTable(raw)).toEqual({
      columns: [
        { label: '선수', type: 'text' },
        { label: '홈런', type: 'number' },
        { label: '타율', type: 'number' },
        { label: '포지션', type: 'text' },
        { label: '이닝', type: 'number' },
      ],
      rows: [['오스틴', 41, '0.331', '내야수', '160⅓']],
      hasMore: false,
    });
  });

  it('keeps 10 rows and flags more', () => {
    const rows = Array.from({ length: 11 }, (_, i) => [String(i)]);
    const table = toResultTable({
      fields: [{ name: 'wins', typeId: INT2 }],
      rows,
    });
    expect(table.rows).toHaveLength(10);
    expect(table.hasMore).toBe(true);
  });

  it('rounds long averages and keeps count as a number', () => {
    const table = toResultTable({
      fields: [
        { name: '평균 홈런', typeId: NUMERIC },
        { name: 'count', typeId: INT8 },
      ],
      rows: [['12.3456789', '5']],
    });
    expect(table.columns.map((c) => c.label)).toEqual(['평균 홈런', '개수']);
    expect(table.rows[0]).toEqual(['12.346', 5]);
  });
});

describe('columnLabel', () => {
  it('hides unknown ascii names', () => {
    expect(columnLabel('x1')).toBe('값');
    expect(columnLabel('HOME_RUNS')).toBe('홈런');
  });
});

describe('formatInnings', () => {
  it.each([
    ['160.0', '160'],
    ['160.2', '160⅔'],
    ['abc', 'abc'],
  ])('%s → %s', (raw, expected) => {
    expect(formatInnings(raw)).toBe(expected);
  });
});

describe('isEmptyResult', () => {
  it('treats no rows, a null aggregate and a zero count as empty', () => {
    expect(isEmptyResult({ fields: [], rows: [] })).toBe(true);
    expect(
      isEmptyResult({
        fields: [{ name: 'max', typeId: INT2 }],
        rows: [[null]],
      }),
    ).toBe(true);
    expect(
      isEmptyResult({
        fields: [{ name: 'count', typeId: INT8 }],
        rows: [['0']],
      }),
    ).toBe(true);
    expect(
      isEmptyResult({
        fields: [{ name: '경기 수', typeId: INT8 }],
        rows: [['0']],
      }),
    ).toBe(false);
  });
});
