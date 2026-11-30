import { appQueryFilterSql } from './db-metrics.repository.impl';

describe('appQueryFilterSql', () => {
  const sql = appQueryFilterSql('q.query');

  it('negates the conditions on the given column', () => {
    expect(sql.trim().startsWith('NOT (')).toBe(true);
    expect(sql.match(/q\.query/g)).toHaveLength(4);
  });

  it('drops pg_stat_statements, own tables and system catalog queries', () => {
    expect(sql).toContain("ILIKE '%pg_stat_statements%'");
    expect(sql).toContain("'\\m(db_queries|db_query_metrics)\\M'");
    expect(sql).toContain("'\\m(from|join)\\s+(pg_catalog\\.)?pg_[a-z_]+'");
    expect(sql).toContain("'\\m(pg_catalog|information_schema)\\.'");
  });
});
