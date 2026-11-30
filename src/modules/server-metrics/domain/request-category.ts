/** 요청 지표의 분류. 관리자 웹의 기본 보기(`scope=app`)는 `app`만 센다. */
export type RequestCategory =
  'app' | 'app-events' | 'admin' | 'ops' | 'unmatched';

/** 조회 범위. `app`은 앱 API만, `all`은 모든 요청. */
export type MetricScope = 'app' | 'all';

export const METRIC_SCOPES: readonly MetricScope[] = ['app', 'all'];

/** 어느 컨트롤러에도 맞지 않은 요청(봇 스캔 등)이 기록되는 라우트 이름. */
export const UNMATCHED_ROUTE = '(unmatched)';

/**
 * 앱이 아닌 요청의 판별 기준. 위에서부터 처음 맞는 규칙의 분류를 쓰고, 맞는 규칙이 없으면 `app`이다.
 * `route`는 정확히 같은 라우트, `prefix`는 그 접두사로 시작하는 라우트, `method`가 있으면 메서드도 같아야 한다.
 * 집계 SQL의 WHERE도 이 목록으로 만들어 두 기준이 어긋나지 않게 한다.
 * 앱이 부르지 않는 라우트를 새로 추가하면 여기에 규칙을 더한다.
 */
export interface RequestCategoryRule {
  category: Exclude<RequestCategory, 'app'>;
  method?: string;
  route?: string;
  prefix?: string;
}

export const NON_APP_ROUTE_RULES: readonly RequestCategoryRule[] = [
  { category: 'unmatched', route: UNMATCHED_ROUTE },
  { category: 'app-events', method: 'POST', route: '/app-events' },
  { category: 'admin', route: '/admin' },
  { category: 'admin', prefix: '/admin/' },
  { category: 'ops', route: '/scrape' },
  { category: 'ops', prefix: '/scrape/' },
  { category: 'ops', route: '/scrape-source-health' },
  { category: 'ops', prefix: '/scrape-source-health/' },
];

function matches(rule: RequestCategoryRule, method: string, route: string) {
  if (rule.method !== undefined && rule.method !== method) return false;
  if (rule.route !== undefined) return route === rule.route;
  if (rule.prefix !== undefined) return route.startsWith(rule.prefix);
  return false;
}

export function categorizeRequest(
  method: string,
  route: string,
): RequestCategory {
  const rule = NON_APP_ROUTE_RULES.find((r) => matches(r, method, route));
  return rule ? rule.category : 'app';
}
