import { categorizeRequest, UNMATCHED_ROUTE } from './request-category';

describe('categorizeRequest', () => {
  it.each([
    ['GET', '/games', 'app'],
    ['GET', '/games/:id', 'app'],
    ['GET', '/game-summaries/:gameId', 'app'],
    ['GET', '/standings', 'app'],
    ['GET', '/records', 'app'],
    ['GET', '/teams', 'app'],
    ['GET', '/players/:id', 'app'],
    ['POST', '/app-events', 'app-events'],
    ['GET', '/admin/overview', 'admin'],
    ['POST', '/admin/auth/login', 'admin'],
    ['GET', '/admin/server/endpoints', 'admin'],
    ['GET', '/admin', 'admin'],
    ['POST', '/scrape/games', 'ops'],
    ['GET', '/scrape-source-health', 'ops'],
    ['GET', UNMATCHED_ROUTE, 'unmatched'],
    ['POST', UNMATCHED_ROUTE, 'unmatched'],
  ])('%s %s → %s', (method, route, expected) => {
    expect(categorizeRequest(method, route)).toBe(expected);
  });

  it('matches whole path segments only', () => {
    expect(categorizeRequest('GET', '/administrators')).toBe('app');
    expect(categorizeRequest('GET', '/scraped-items')).toBe('app');
  });
});
