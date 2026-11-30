import { appQueryFilterSql } from './db-metrics.repository.impl';

describe('appQueryFilterSql', () => {
  const sql = appQueryFilterSql('q.query');

  it('negates the conditions on the given column', () => {
    expect(sql.trim().startsWith('NOT (')).toBe(true);
    expect(sql.match(/q\.query/g)).toHaveLength(7);
  });

  it('drops pg_stat_statements, own tables and system catalog queries', () => {
    expect(sql).toContain("ILIKE '%pg_stat_statements%'");
    expect(sql).toContain("'\\m(db_queries|db_query_metrics)'");
    expect(sql).toContain("'\\m(from|join)\\s+(pg_catalog\\.)?pg_[a-z_]+'");
    expect(sql).toContain("'\\m(pg_catalog|information_schema)\"?\\.'");
  });

  it('drops pg_dump sequence reads and migration runner queries', () => {
    expect(sql).toContain("'\\mlast_value\\s*,\\s*is_called\\s+from\\M'");
    expect(sql).toContain("'\\m(from|into)\\s+\"?migrations\\M'");
    expect(sql).toContain(
      "'^\\s*select\\s+(\\*\\s+from\\s+)?(version|current_schema)\\(\\)\\s*$'",
    );
  });
});
