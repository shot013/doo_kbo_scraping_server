const SEASON_ONLY_TABLES = ['season_batting_stats', 'season_pitching_stats'];

/** 답 카드의 기준 글자. SQL이 고른 시즌과 표로 정한다. */
export function buildBasis(sql: string, baseSeason: number): string {
  const lower = sql.toLowerCase();
  const tables = [...lower.matchAll(/\b(?:from|join)\s+([a-z_]+)/g)].map(
    (m) => m[1],
  );
  const dataTables = tables.filter((t) =>
    [...SEASON_ONLY_TABLES, 'standings', 'games', 'players'].includes(t),
  );
  if (dataTables.length > 0 && dataTables.every((t) => t === 'players')) {
    return '현재 명단 기준';
  }
  const years = [
    ...lower.matchAll(/season_year\s*(?:=|in\s*\()\s*(\d{4})/g),
    ...lower.matchAll(/'(\d{4})-\d{2}-\d{2}'/g),
  ].map((m) => Number(m[1]));
  const year = years.length > 0 ? Math.max(...years) : baseSeason;
  const regular =
    /series\s*=\s*'regular'/.test(lower) ||
    (dataTables.length > 0 &&
      dataTables.every((t) => SEASON_ONLY_TABLES.includes(t)));
  return `${year} ${regular ? '정규시즌' : '시즌'} 기준`;
}
