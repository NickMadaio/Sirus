import type { ProbeTestResult } from '@sirus/contracts'

type Maybe = ProbeTestResult | undefined

export function measureNumber(test: Maybe, key: string, fallback: number): number {
  const value = test?.measure[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function measureBool(test: Maybe, key: string, fallback: boolean): boolean {
  const value = test?.measure[key]
  return typeof value === 'boolean' ? value : fallback
}

export function measureString<T extends string>(
  test: Maybe,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const value = test?.measure[key]
  return allowed.find((candidate) => candidate === value) ?? fallback
}

export function measureStrings<T extends string>(
  test: Maybe,
  key: string,
  allowed: readonly T[],
): readonly T[] {
  const value = test?.measure[key]
  if (!Array.isArray(value)) return []
  return allowed.filter((candidate) => value.includes(candidate))
}
