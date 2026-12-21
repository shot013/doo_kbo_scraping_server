/**
 * 모델이 물은 값 열만 고르고 "누구의 값인지"(이름 열)나 "왜 그 행인지"(정렬·최댓값 기준 열)를
 * 빠뜨린 SQL에 그 열을 채워 넣는다. 로컬 7B 시험에서 틀린 답의 절반이 값은 맞고 이 열만
 * 빠진 경우였다(KAN-165, 지시문 규칙으로는 더 줄지 않음).
 *
 * 바깥 SELECT가 표 하나만 읽고 묶음(집계, GROUP BY, DISTINCT, 집합 연산, WITH)이 없을 때만
 * 고친다. 그 밖의 꼴이거나 읽기 애매하면 받은 SQL을 그대로 돌려준다. 넣는 열은 모두 그 표에
 * 있는 열이라 실행 결과의 행은 바뀌지 않고 열만 늘거나 순서가 바뀐다. 정렬 기준 열은 앱 첫 화면에
 * 보이도록 이름 열 바로 뒤에 둔다.
 */

/** 표마다 앞에 둘 이름 열. sql-prompt의 출력 규칙과 같다. */
export const NAME_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  season_batting_stats: ['player_name', 'team_name'],
  season_pitching_stats: ['player_name', 'team_name'],
  standings: ['team_name'],
  players: ['name', 'team_name'],
  player_moves: [
    'announced_on',
    'player_name',
    'move_type',
    'from_team_name',
    'to_team_name',
  ],
  games: [
    'game_date',
    'home_team_name',
    'home_score',
    'away_team_name',
    'away_score',
  ],
};

/** 기준 열로 넣지 않는 열(행 번호라 답에 보여 줄 값이 아니다). */
const NEVER_EVIDENCE = new Set(['id']);

const AGGREGATE_OR_WINDOW =
  /\b(count|sum|avg|min|max|string_agg|array_agg|bool_and|bool_or|every|stddev\w*|variance)\s*\(|\bover\s*\(/i;
const BLOCKING_CLAUSE =
  /\b(group\s+by|having|union|intersect|except|window)\b/i;
const CLAUSE_START = /\b(where|order\s+by|limit|offset|fetch)\b/i;
const TABLE_REF =
  /^\s*([a-z_][a-z0-9_]*)(?:\s+(?:as\s+)?(?!(?:where|order|limit|offset|fetch|join|inner|left|right|full|cross|natural|on|using|group|having|union|intersect|except|window)\b)[a-z_][a-z0-9_]*)?/i;
const IDENTIFIER = /^(?:[a-z_][a-z0-9_]*\.)?"?([a-z_][a-z0-9_]*)"?$/i;
const SELECT_ITEM =
  /^(?:[a-z_][a-z0-9_]*\.)?"?([a-z_][a-z0-9_]*)"?(?:\s+(?:as\s+)?"?([^"]+)"?)?$/i;
const TRAILING_ALIAS = /\s(?:as\s+)?"?([a-z_][a-z0-9_]*)"?$/i;
const EXTREMUM_FILTER =
  /(?:[a-z_][a-z0-9_]*\.)?([a-z_][a-z0-9_]*)\s*=\s*\(\s*select\s+(?:max|min)\s*\(/gi;

export function completeEvidenceColumns(sql: string): string {
  const head = /^\s*select\s+/i.exec(sql);
  if (!head || /^(distinct|all)\b/i.test(sql.slice(head[0].length))) {
    return sql;
  }
  const masked = maskNested(sql);
  // 주석이 있으면 이어 붙인 열이 주석에 먹히거나 주석 안 낱말을 잘못 읽으므로 손대지 않는다.
  if (masked.includes('--') || masked.includes('/*')) return sql;
  const listStart = head[0].length;
  const fromMatch = /\bfrom\b/i.exec(masked.slice(listStart));
  if (!fromMatch) return sql;
  const fromAt = listStart + fromMatch.index;
  const selectList = sql.slice(listStart, fromAt);
  const restAt = fromAt + fromMatch[0].length;
  const rest = masked.slice(restAt);
  if (BLOCKING_CLAUSE.test(rest)) return sql;

  // FROM 뒤에는 표 하나(별칭은 있어도 됨)만 있어야 한다. JOIN, 쉼표, 하위 질의면 그대로 둔다.
  const table = TABLE_REF.exec(rest);
  if (!table) return sql;
  const names = NAME_COLUMNS[table[1].toLowerCase()];
  if (!names) return sql;
  const afterTable = rest.slice(table[0].length);
  const clause = CLAUSE_START.exec(afterTable);
  if ((clause ? afterTable.slice(0, clause.index) : afterTable).trim() !== '') {
    return sql;
  }

  const items = splitTopLevel(selectList);
  if (items.length === 0) return sql;
  if (items.some((item) => maskNested(item).includes('*'))) return sql;
  if (AGGREGATE_OR_WINDOW.test(selectList)) return sql;

  const present = new Set<string>();
  for (const item of items) {
    const parsed = SELECT_ITEM.exec(item.trim());
    if (parsed) {
      present.add(parsed[1].toLowerCase());
      if (parsed[2]) present.add(parsed[2].trim().toLowerCase());
    }
    // 식에 붙인 별칭(round(era, 2) AS era2)도 이미 있는 이름으로 본다. ORDER BY가 별칭을 가리킬 때
    // 표에 없는 열을 더하지 않게 한다. 마지막 낱말을 별칭으로 잘못 읽어도 덜 더할 뿐이다.
    const alias = TRAILING_ALIAS.exec(item.trim());
    if (alias) present.add(alias[1].toLowerCase());
  }

  // 맨 앞 이름 열(선수·팀·날짜)이 있으면 누구의 값인지는 이미 보이므로 이름 열은 더하지 않는다.
  const missingNames = present.has(names[0])
    ? []
    : names.filter((name) => !present.has(name));
  const evidence: string[] = [];
  const addEvidence = (column: string) => {
    const name = column.toLowerCase();
    if (
      !present.has(name) &&
      !missingNames.includes(name) &&
      !NEVER_EVIDENCE.has(name) &&
      !evidence.includes(name)
    ) {
      evidence.push(name);
    }
  };
  // ORDER BY 2처럼 위치 번호를 쓰면 열을 더하거나 옮기는 순간 다른 열을 가리키게 되므로 손대지 않는다.
  if (hasPositionalOrderBy(sql.slice(restAt), rest)) return sql;
  const ordering = orderByColumns(sql.slice(restAt), rest);
  for (const column of ordering) addEvidence(column);
  // 바깥 WHERE의 "열 = (SELECT max/min(...))"만 본다. 하위 질의 안의 조건은 다른 표일 수 있다.
  for (const match of sql.slice(restAt).matchAll(EXTREMUM_FILTER)) {
    const at = restAt + match.index;
    if (masked[at] === sql[at]) addEvidence(match[1]);
  }

  const listed = [
    ...missingNames,
    ...items.map((item) => item.trim()),
    ...evidence,
  ];
  const moved = moveSortColumnForward(listed, names, ordering[0]);
  if (missingNames.length === 0 && evidence.length === 0 && !moved) return sql;
  return `${sql.slice(0, listStart)}${(moved ?? listed).join(', ')} ${sql.slice(fromAt)}`;
}

/**
 * 고른 열이 많을 때 줄 세운 기준 열이 맨 끝에 있으면 앱 첫 화면에서 안 보인다.
 * 기준 열을 앞쪽 이름 열 바로 뒤로 옮긴 목록을 돌려주고, 옮길 것이 없으면 null.
 */
function moveSortColumnForward(
  items: string[],
  names: readonly string[],
  sortColumn: string | undefined,
): string[] | null {
  if (!sortColumn) return null;
  const columnOf = (item: string) =>
    SELECT_ITEM.exec(item.trim())?.[1].toLowerCase();
  const at = items.findIndex(
    (item) => columnOf(item) === sortColumn.toLowerCase(),
  );
  let leading = 0;
  while (
    leading < items.length &&
    names.includes(columnOf(items[leading]) ?? '')
  ) {
    leading += 1;
  }
  if (at <= leading) return null;
  const moved = items.map((item) => item.trim());
  const [sort] = moved.splice(at, 1);
  moved.splice(leading, 0, sort);
  return moved;
}

function hasPositionalOrderBy(rest: string, maskedRest: string): boolean {
  const order =
    /\border\s+by\b([\s\S]*?)(?:\blimit\b|\boffset\b|\bfetch\b|$)/i.exec(
      maskedRest,
    );
  if (!order) return false;
  return splitTopLevel(order[1]).some((item) => /^\s*\d+\b/.test(item));
}

/** ORDER BY에 열 이름만 쓴 항목의 열. 식이나 위치 번호는 건너뛴다. 위치는 바깥 단계 글에서 찾는다. */
function orderByColumns(rest: string, maskedRest: string): string[] {
  const order =
    /\border\s+by\b([\s\S]*?)(?:\blimit\b|\boffset\b|\bfetch\b|$)/i.exec(
      maskedRest,
    );
  if (!order) return [];
  const start = order.index + order[0].indexOf(order[1]);
  return splitTopLevel(rest.slice(start, start + order[1].length))
    .map((item) =>
      item
        .trim()
        .replace(/\s+nulls\s+(first|last)$/i, '')
        .replace(/\s+(asc|desc)$/i, '')
        .trim(),
    )
    .map((item) => IDENTIFIER.exec(item)?.[1])
    .filter((column): column is string => column !== undefined);
}

/** 괄호 안과 따옴표 안의 글자를 공백으로 바꿔 바깥 단계의 글만 남긴다(길이는 그대로). */
export function maskNested(text: string): string {
  let depth = 0;
  let quote: string | null = null;
  let out = '';
  // 코드 단위로 돌아야 이모지 같은 글자가 있어도 길이가 원문과 같다.
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      out += ' ';
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      out += ' ';
    } else if (ch === '(') {
      depth += 1;
      out += depth === 1 ? '(' : ' ';
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
      out += depth === 0 ? ')' : ' ';
    } else {
      out += depth > 0 ? ' ' : ch;
    }
  }
  return out;
}

/** 바깥 단계의 쉼표로 나눈다. */
function splitTopLevel(text: string): string[] {
  const masked = maskNested(text);
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < masked.length; i += 1) {
    if (masked[i] === ',') {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.filter((part) => part.trim() !== '');
}
