import {
  columnLabel,
  formatInnings,
  formatRate,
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
      rows: [['오스틴', 41, '.331', '내야수', '160⅓']],
      hasMore: false,
    });
  });

  it('puts player and team first, shortens teams and rates', () => {
    const table = toResultTable({
      fields: [
        { name: 'ops', typeId: NUMERIC },
        { name: 'team_name', typeId: VARCHAR },
        { name: 'player_name', typeId: VARCHAR },
        { name: 'era', typeId: NUMERIC },
      ],
      rows: [
        ['1.032', 'kt wiz', '안현민', '2.13'],
        ['0.912', 'LG 트윈스', '오스틴', null],
      ],
    });
    expect(table.columns.map((c) => c.label)).toEqual([
      '선수',
      '팀',
      'OPS',
      '평균자책점',
    ]);
    expect(table.rows).toEqual([
      ['안현민', 'KT', '1.032', '2.13'],
      ['오스틴', 'LG', '.912', null],
    ]);
  });

  it('drops team_code when team_name is also selected', () => {
    const table = toResultTable({
      fields: [
        { name: 'team_code', typeId: VARCHAR },
        { name: 'team_name', typeId: VARCHAR },
        { name: 'wins', typeId: INT2 },
      ],
      rows: [['KT', 'kt wiz', '80']],
    });
    expect(table.columns.map((c) => c.label)).toEqual(['팀', '승']);
    expect(table.rows).toEqual([['KT', 80]]);
  });

  it('turns team codes into short names', () => {
    const table = toResultTable({
      fields: [
        { name: 'home_team_code', typeId: VARCHAR },
        { name: 'away_team_code', typeId: VARCHAR },
      ],
      rows: [['HT', 'SK']],
    });
    expect(table.columns.map((c) => c.label)).toEqual(['홈', '원정']);
    expect(table.rows).toEqual([['KIA', 'SSG']]);
  });

  it('labels player move columns and shortens their teams (KAN-167)', () => {
    const table = toResultTable({
      fields: [
        { name: 'announced_on', typeId: VARCHAR },
        { name: 'player_name', typeId: VARCHAR },
        { name: 'move_type', typeId: VARCHAR },
        { name: 'from_team_name', typeId: VARCHAR },
        { name: 'to_team_name', typeId: VARCHAR },
      ],
      rows: [
        ['2026-12-05', '구자욱', 'FA 계약', '삼성 라이온즈', 'SSG 랜더스'],
      ],
    });
    expect(table.columns.map((c) => c.label)).toEqual([
      '선수',
      '공시일',
      '종류',
      '이전 팀',
      '새 팀',
    ]);
    expect(table.rows).toEqual([
      ['구자욱', '2026-12-05', 'FA 계약', '삼성', 'SSG'],
    ]);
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

describe('formatRate', () => {
  it('drops the leading zero like the record tab', () => {
    expect(formatRate('0.3521')).toBe('.352');
    expect(formatRate('1.0320')).toBe('1.032');
    expect(formatRate('0')).toBe('.000');
  });
});
