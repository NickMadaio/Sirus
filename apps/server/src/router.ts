import { ROUTES, type Route, type RouteName } from '@sirus/app-api'

export interface CompiledRoute {
  readonly name: RouteName
  readonly route: Route
  readonly pattern: RegExp
  readonly keys: readonly string[]
}

export interface RouteMatch {
  readonly compiled: CompiledRoute
  readonly params: Readonly<Record<string, string>>
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function compile(name: RouteName, route: Route): CompiledRoute {
  const keys: string[] = []
  const source = route.path
    .split('/')
    .map((part) => {
      if (!part.startsWith(':')) return escape(part)
      keys.push(part.slice(1))
      return '([^/]+)'
    })
    .join('/')
  return { name, route, pattern: new RegExp(`^${source}$`), keys }
}

/** The route table from `@sirus/app-api`, compiled once. */
export function compileRoutes(): readonly CompiledRoute[] {
  return (Object.entries(ROUTES) as [RouteName, Route][]).map(([name, route]) =>
    compile(name, route),
  )
}

export type Resolution =
  | { readonly kind: 'match'; readonly match: RouteMatch }
  | { readonly kind: 'method_not_allowed' }
  | { readonly kind: 'not_found' }

function decode(value: string): string | undefined {
  try {
    return decodeURIComponent(value)
  } catch {
    return undefined
  }
}

function paramsOf(
  compiled: CompiledRoute,
  groups: RegExpExecArray,
): Record<string, string> | undefined {
  const entries = compiled.keys.map((key, index) => [key, decode(groups[index + 1] ?? '')] as const)
  if (entries.some(([, value]) => value === undefined)) return undefined
  return Object.fromEntries(entries) as Record<string, string>
}

export function resolveRoute(
  routes: readonly CompiledRoute[],
  method: string,
  pathname: string,
): Resolution {
  let pathMatched = false
  for (const compiled of routes) {
    const groups = compiled.pattern.exec(pathname)
    if (groups === null) continue
    pathMatched = true
    if (compiled.route.method !== method) continue
    const params = paramsOf(compiled, groups)
    if (params === undefined) return { kind: 'not_found' }
    return { kind: 'match', match: { compiled, params } }
  }
  return pathMatched ? { kind: 'method_not_allowed' } : { kind: 'not_found' }
}
