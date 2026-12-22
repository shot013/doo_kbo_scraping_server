import { maskNested } from './evidence-columns';

/**
 * 비율 기록(타율, 평균자책점 등)으로 줄 세운 상위 N명이나 최고·최저 기록 선수에 규정타석·규정이닝 조건이 없으면 넣는다.
 * 조건이 없으면 1이닝 던진 0.00 투수가 1위로 나온다. 7B가 지시문 규칙을 자주 빠뜨려서
 * 서버가 기본값으로 채운다(KAN-165). 사용자가 "규정 상관없이", "모든 선수"처럼 말하거나
 * 이닝·타석 기준을 직접 정하면 넣지 않는다.
 */
const RATE_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  season_batting_stats: [
    'batting_average',
    'on_base_pct',
    'slugging_pct',
    'ops',
    'scoring_position_avg',
  ],
  season_pitching_stats: ['era', 'whip', 'win_pct'],
};

const ALL_PLAYERS =
  /규정\s*(?:상관|무관|관계|없이|미달|안\s*채운|못\s*채운)|(?:전체|모든)\s*(?:선수|타자|투수)/;
/** 사용자가 직접 정한 기준(타석·타수·이닝·경기 수)이 있으면 규정 조건을 덧씌우지 않는다. */
const OWN_THRESHOLD = /\b(plate_appearances|at_bats|innings_pitched|games)\b/i;
/** 규정을 못 채우는 대상(구원 투수, 이름을 댄 선수). 최고·최저 꼴에 규정 조건을 넣으면 0행이 된다. */
const MAY_NOT_QUALIFY = /\b(saves|holds|player_name)\b/i;
/** `타율 = (SELECT max(타율) FROM 표 WHERE …)`. 안쪽 조건에 괄호가 있으면 맞추지 않는다. */
const EXTREME =
  /\b([a-z_]+)\s*=\s*\(\s*select\s+(max|min)\s*\(\s*([a-z_]+)\s*\)\s+from\s+([a-z_]+)(?:\s+where\s+([^()]+?))?\s*\)/gi;
/** `비율 기록 = (SELECT …)` 꼴. */
const RATE_SUBQUERY = /\b([a-z_]+)\s*=\s*\(\s*select\b/gi;
/** 안쪽 조건 뒤에 이런 절이나 주석이 있으면 괄호로 묶을 수 없다. */
const INNER_TAIL =
  /--|\/\*|\b(?:group\s+by|having|order\s+by|limit|offset|fetch|union|intersect|except)\b/i;

export function applyQualifiedDefault(sql: string, question: string): string {
  if (ALL_PLAYERS.test(question) || /\bqualified\b/i.test(sql)) return sql;
  if (!/^\s*select\b/i.test(sql)) return sql;
  const masked = maskNested(sql);
  // 주석이 있으면 이어 붙인 글이 주석에 먹히거나 주석 안 낱말을 잘못 읽으므로 손대지 않는다.
  if (masked.includes('--') || masked.includes('/*')) return sql;
  if (/\b(join|group\s+by|having|union|intersect|except)\b/i.test(masked)) {
    return sql;
  }
  const from = /\bfrom\s+([a-z_][a-z0-9_]*)/i.exec(masked);
  const rates = from && RATE_COLUMNS[from[1].toLowerCase()];
  if (!from || !rates) return sql;
  // FROM 뒤에 쉼표가 있으면 표가 둘 이상이다(qualified가 모호해진다).
  const fromTail = masked
    .slice(from.index)
    .split(/\b(?:where|order\s+by)\b/i)[0];
  if (fromTail.includes(',')) return sql;
  const comparesSubquery = [...sql.matchAll(RATE_SUBQUERY)].some((match) =>
    rates.includes(match[1].toLowerCase()),
  );
  if (comparesSubquery) {
    return qualifyExtreme(sql, masked, from[1].toLowerCase(), rates) ?? sql;
  }
  const order =
    /\border\s+by\s+(?:[a-z_][a-z0-9_]*\.)?([a-z_][a-z0-9_]*)/i.exec(masked);
  if (!order || !rates.includes(order[1].toLowerCase())) return sql;
  if (!/\blimit\b/i.test(masked.slice(order.index))) return sql;

  const head = sql.slice(0, order.index).trimEnd();
  const tail = sql.slice(order.index);
  const where = /\bwhere\b/i.exec(masked.slice(0, order.index));
  if (!where) return `${head} WHERE qualified = true ${tail}`;
  const conditionAt = where.index + where[0].length;
  // 괄호 안에 쓴 기준도 보도록 가리지 않은 원문에서 찾는다.
  if (OWN_THRESHOLD.test(sql.slice(conditionAt, order.index))) return sql;
  return `${sql.slice(0, conditionAt)} qualified = true AND (${sql.slice(conditionAt, order.index).trim()}) ${tail}`;
}

/**
 * 최고·최저 기록 선수를 하위 질의로 고른 꼴이면 바깥과 안쪽 조건에 함께 규정 조건을 넣는다.
 * 한쪽에만 넣으면 결과가 0행이 되므로 확실히 아는 꼴이 아니면 null을 돌려준다.
 */
function qualifyExtreme(
  sql: string,
  masked: string,
  table: string,
  rates: readonly string[],
): string | null {
  const matches = [...sql.matchAll(EXTREME)];
  if (matches.length !== 1) return null;
  const { index } = matches[0];
  const [text, column, fn, inner, innerTable, innerWhere] = matches[0];
  const rate = column.toLowerCase();
  if (
    !rates.includes(rate) ||
    inner.toLowerCase() !== rate ||
    innerTable.toLowerCase() !== table
  ) {
    return null;
  }
  // 더 깊은 하위 질의나 따옴표 안에 있으면(가려져 있으면) 바깥 조건과 짝이 아니다.
  if (masked[index] !== sql[index]) return null;
  // 따옴표 수가 홀수면 따옴표 안의 `)`를 하위 질의의 끝으로 잘못 본 것이다.
  if (
    innerWhere &&
    (INNER_TAIL.test(innerWhere) || innerWhere.split("'").length % 2 === 0)
  ) {
    return null;
  }
  const where = /\bwhere\b/i.exec(masked);
  if (!where || where.index > index) return null;
  const conditionAt = where.index + where[0].length;
  const end = /\b(?:order\s+by|limit|offset|fetch|window|for)\b/i.exec(
    masked.slice(conditionAt),
  );
  const tailAt = end ? conditionAt + end.index : sql.length;
  if (index > tailAt) return null;
  // OR로 이어진 다른 선수까지 규정 조건으로 빠지지 않게 한다.
  if (/\bor\b/i.test(masked.slice(conditionAt, tailAt))) return null;
  const conditions = sql.slice(conditionAt, tailAt);
  if (OWN_THRESHOLD.test(conditions) || MAY_NOT_QUALIFY.test(conditions)) {
    return null;
  }

  const condition = innerWhere
    ? `qualified = true AND (${innerWhere})`
    : 'qualified = true';
  const extreme = `${column} = (SELECT ${fn}(${inner}) FROM ${innerTable} WHERE ${condition})`;
  // 바깥에는 OR가 없으니 괄호로 묶지 않는다. 묶으면 evidence-columns가 기준 열을 찾지 못한다.
  return `${sql.slice(0, conditionAt)} qualified = true AND${sql.slice(conditionAt, index)}${extreme}${sql.slice(index + text.length)}`;
}
