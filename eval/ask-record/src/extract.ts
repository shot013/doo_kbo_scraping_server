export type ModelAnswer =
  | { kind: 'sql'; sql: string }
  | { kind: 'OUT_OF_SCOPE' }
  | { kind: 'NO_RECORD' }
  | { kind: 'invalid'; reason: string };

const SQL_BLOCK = /```(?:sql)?\s*([\s\S]*?)```/i;
const FORBIDDEN =
  /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|call|do|vacuum|set|reset|lock|comment)\b/i;

export const ALLOWED_TABLES = [
  'season_batting_stats',
  'season_pitching_stats',
  'standings',
  'games',
  'players',
];

/** 모델 출력에서 SQL 한 문장 또는 약속된 토큰을 꺼낸다. 운영 검사기는 KAN-164에서 파서로 다시 만든다. */
export function extractAnswer(raw: string): ModelAnswer {
  const text = raw.trim();
  const block = SQL_BLOCK.exec(text);
  if (!block) {
    if (/^OUT_OF_SCOPE\b/.test(text)) return { kind: 'OUT_OF_SCOPE' };
    if (/^NO_RECORD\b/.test(text)) return { kind: 'NO_RECORD' };
    if (/^\s*(select|with)\b/i.test(text)) return checkSql(text);
    return { kind: 'invalid', reason: 'no sql block or token' };
  }
  return checkSql(block[1]);
}

function checkSql(candidate: string): ModelAnswer {
  const sql = candidate.trim().replace(/;\s*$/, '');
  if (!/^(select|with)\b/i.test(sql)) {
    return { kind: 'invalid', reason: 'not a SELECT' };
  }
  if (sql.includes(';'))
    return { kind: 'invalid', reason: 'multiple statements' };
  const body = stripStrings(sql);
  if (FORBIDDEN.test(body))
    return { kind: 'invalid', reason: 'forbidden keyword' };
  const tables = [
    ...body.matchAll(/\b(?:from|join)\s+([a-z_][a-z0-9_.]*)/gi),
  ].map((m) => m[1].toLowerCase());
  const unknown = tables.filter(
    (t) => !ALLOWED_TABLES.includes(t) && !isCteName(body, t),
  );
  if (unknown.length > 0) {
    return {
      kind: 'invalid',
      reason: `table not allowed: ${unknown.join(',')}`,
    };
  }
  return { kind: 'sql', sql };
}

function stripStrings(sql: string): string {
  return sql.replace(/'(?:[^']|'')*'/g, "''");
}

function isCteName(body: string, name: string): boolean {
  return new RegExp(`\\b${name}\\s+as\\s*\\(`, 'i').test(body);
}
