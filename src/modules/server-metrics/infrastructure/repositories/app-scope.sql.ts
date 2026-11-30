import { NON_APP_ROUTE_RULES } from '../../domain/request-category';

/**
 * `scope=app` 조회의 WHERE 조건. domain의 `NON_APP_ROUTE_RULES`에 맞는 행을 뺀다.
 * `bind`는 값을 받아 자리표시자(`$3`, `:scope0` 등)를 돌려준다.
 */
export function appOnlyCondition(
  bind: (value: string) => string,
  columns: { method: string; route: string } = {
    method: 'method',
    route: 'route',
  },
): string {
  const clauses = NON_APP_ROUTE_RULES.map((rule) => {
    const parts: string[] = [];
    if (rule.method !== undefined) {
      parts.push(`${columns.method} = ${bind(rule.method)}`);
    }
    if (rule.route !== undefined) {
      parts.push(`${columns.route} = ${bind(rule.route)}`);
    } else if (rule.prefix !== undefined) {
      parts.push(`starts_with(${columns.route}, ${bind(rule.prefix)})`);
    }
    return `(${parts.join(' AND ')})`;
  });
  return `NOT (${clauses.join(' OR ')})`;
}

/** 위치 자리표시자(`$n`)용. 값을 `params` 끝에 넣는다. */
export function positionalBinder(params: unknown[]) {
  return (value: string): string => {
    params.push(value);
    return `$${params.length}`;
  };
}

/** TypeORM 쿼리 빌더의 이름 자리표시자(`:scope0`)용. 값은 `params`에 모인다. */
export function namedBinder(params: Record<string, string>) {
  return (value: string): string => {
    const name = `scope${Object.keys(params).length}`;
    params[name] = value;
    return `:${name}`;
  };
}
