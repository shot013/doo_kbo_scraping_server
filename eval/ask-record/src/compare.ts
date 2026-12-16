export type Row = Record<string, unknown>;

export interface CompareResult {
  match: boolean;
  reason?: string;
}

function normalize(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' || typeof value === 'bigint') {
    return Number(value).toFixed(3);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed).toFixed(3);
    return trimmed;
  }
  if (typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function columns(rows: Row[]): string[][] {
  if (rows.length === 0) return [];
  const names = Object.keys(rows[0]);
  return names.map((name) => rows.map((row) => normalize(row[name])));
}

/**
 * 실행 결과 비교(execution accuracy). 행 수가 같고, 정답의 열마다 같은 값을 가진 열이
 * 후보 결과에 있으면 맞다고 본다. 후보가 열을 더 내는 것은 허용한다.
 * ordered면 행 순서까지, 아니면 열 값의 모음만 비교한다.
 */
export function compareResults(
  gold: Row[],
  candidate: Row[],
  ordered: boolean,
): CompareResult {
  if (gold.length !== candidate.length) {
    return {
      match: false,
      reason: `row count ${candidate.length} != ${gold.length}`,
    };
  }
  if (gold.length === 0) return { match: true };
  const prepare = (col: string[]) =>
    (ordered ? col : [...col].sort()).join('\u0001');
  const candidateCols = columns(candidate).map(prepare);
  const used = new Set<number>();
  for (const goldCol of columns(gold).map(prepare)) {
    const index = candidateCols.findIndex(
      (col, i) => !used.has(i) && col === goldCol,
    );
    if (index < 0) return { match: false, reason: 'column values differ' };
    used.add(index);
  }
  return { match: true };
}
