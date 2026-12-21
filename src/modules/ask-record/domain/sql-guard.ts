/**
 * SQL 작성 모델의 출력에서 SELECT 한 문장 또는 약속된 토큰만 꺼낸다.
 * 이 검사는 첫 번째 거름망이다. 실제로 막는 것은 읽기 전용 DB 계정(허용 표 SELECT 권한만),
 * READ ONLY 트랜잭션, statement_timeout이다(infrastructure/query).
 */

export type ModelSqlAnswer =
  | { kind: 'sql'; sql: string }
  | { kind: 'OUT_OF_SCOPE' }
  | { kind: 'NO_RECORD' }
  | { kind: 'invalid'; reason: string };

export const ALLOWED_TABLES: readonly string[] = [
  'season_batting_stats',
  'season_pitching_stats',
  'standings',
  'games',
  'players',
  'player_moves',
];

export const MAX_SQL_LENGTH = 2000;

const SQL_BLOCK = /```(?:sql)?\s*([\s\S]*?)```/i;
const FORBIDDEN =
  /\b(insert|update|delete|merge|drop|alter|create|truncate|grant|revoke|copy|call|do|vacuum|analyze|set|reset|lock|comment|listen|notify|prepare|execute|into)\b/i;
const FORBIDDEN_FUNCTIONS =
  /\b(pg_\w+|set_config|current_setting|dblink\w*|lo_\w+|txid_\w+|query_to_xml\w*|xpath\w*)\s*\(/i;

export function extractModelAnswer(raw: string): ModelSqlAnswer {
  const text = raw.trim();
  const block = SQL_BLOCK.exec(text);
  if (!block) {
    if (/^OUT_OF_SCOPE\b/.test(text)) return { kind: 'OUT_OF_SCOPE' };
    if (/^NO_RECORD\b/.test(text)) return { kind: 'NO_RECORD' };
    if (/^(select|with)\b/i.test(text)) return checkSql(text);
    return { kind: 'invalid', reason: 'no sql block or token' };
  }
  return checkSql(block[1]);
}

export function checkSql(candidate: string): ModelSqlAnswer {
  const sql = candidate.trim().replace(/;\s*$/, '');
  if (sql.length > MAX_SQL_LENGTH)
    return { kind: 'invalid', reason: 'too long' };
  if (!/^(select|with)\b/i.test(sql)) {
    return { kind: 'invalid', reason: 'not a SELECT' };
  }
  const body = stripLiteralsAndComments(sql);
  if (body.includes(';')) {
    return { kind: 'invalid', reason: 'multiple statements' };
  }
  if (FORBIDDEN.test(body)) {
    return { kind: 'invalid', reason: 'forbidden keyword' };
  }
  if (FORBIDDEN_FUNCTIONS.test(body)) {
    return { kind: 'invalid', reason: 'forbidden function' };
  }
  const tables = [
    ...body.matchAll(/\b(?:from|join)\s+([a-z_"][a-z0-9_."]*)/gi),
  ].map((m) => m[1].replace(/"/g, '').toLowerCase());
  const unknown = tables.filter(
    (t) => !ALLOWED_TABLES.includes(t) && !isCteName(body, t),
  );
  if (unknown.length > 0) {
    return {
      kind: 'invalid',
      reason: `table not allowed: ${[...new Set(unknown)].join(',')}`,
    };
  }
  return { kind: 'sql', sql };
}

function stripLiteralsAndComments(sql: string): string {
  return sql
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ');
}

function isCteName(body: string, name: string): boolean {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) return false;
  return new RegExp(`\\b${name}\\s+as\\s*\\(`, 'i').test(body);
}
