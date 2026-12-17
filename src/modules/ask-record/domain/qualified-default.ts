import { maskNested } from './evidence-columns';

/**
 * 비율 기록(타율, 평균자책점 등)으로 줄 세운 상위 N명에 규정타석·규정이닝 조건이 없으면 넣는다.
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
