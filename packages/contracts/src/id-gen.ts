import { randomUUID } from 'node:crypto'

/** A source of ids such as `turn_…` or `call_…`. Inject one so tests are deterministic. */
export interface IdGen {
  next(prefix: string): string
}

export const randomIdGen: IdGen = {
  next: (prefix) => `${prefix}_${randomUUID().replaceAll('-', '')}`,
}

/** A test id generator: `turn_1`, `turn_2`, `call_1`, ... counted per prefix. */
export function createSequentialIdGen(): IdGen {
  let counts: ReadonlyMap<string, number> = new Map()
  return {
    next: (prefix) => {
      const count = (counts.get(prefix) ?? 0) + 1
      counts = new Map([...counts, [prefix, count]])
      return `${prefix}_${String(count)}`
    },
  }
}
