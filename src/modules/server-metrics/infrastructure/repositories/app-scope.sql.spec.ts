import { NON_APP_ROUTE_RULES } from '../../domain/request-category';
import {
  appOnlyCondition,
  namedBinder,
  positionalBinder,
} from './app-scope.sql';

describe('appOnlyCondition', () => {
  it('builds one clause per domain rule with positional parameters', () => {
    const params: unknown[] = ['from', 'to'];
    const sql = appOnlyCondition(positionalBinder(params));

    expect(sql.startsWith('NOT (')).toBe(true);
    expect(sql.split(' OR ')).toHaveLength(NON_APP_ROUTE_RULES.length);
    expect(sql).toContain('(method = $4 AND route = $5)');
    expect(sql).toContain('starts_with(route, $7)');
    expect(params.slice(2)).toEqual([
      '(unmatched)',
      'POST',
      '/app-events',
      '/admin',
      '/admin/',
      '/scrape',
      '/scrape/',
      '/scrape-source-health',
      '/scrape-source-health/',
    ]);
  });

  it('uses named parameters and column aliases for the query builder', () => {
    const params: Record<string, string> = {};
    const sql = appOnlyCondition(namedBinder(params), {
      method: 'e.method',
      route: 'e.route',
    });

    expect(sql).toContain('(e.route = :scope0)');
    expect(sql).toContain('(e.method = :scope1 AND e.route = :scope2)');
    expect(params.scope0).toBe('(unmatched)');
    expect(Object.keys(params)).toHaveLength(9);
  });
});
