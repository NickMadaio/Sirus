import type { ExecFn } from './types.js'

const DEFAULT_PAGE_BYTES = 4096
/**
 * The pages macOS can hand to a new process without evicting anything in use. Purgeable pages are
 * left out on purpose: they are a subset of the active and inactive pages, so adding them would
 * count the same memory twice.
 */
const REUSABLE = /^Pages (free|inactive|speculative):\s+(\d+)\./

/**
 * Memory a new process could get on macOS, from `vm_stat`: free + inactive + speculative
 * pages, times the page size. `undefined` when the text is not `vm_stat` output.
 */
export function parseVmStat(text: string): number | undefined {
  const sizeMatch = /page size of (\d+) bytes/.exec(text)
  const pageBytes = sizeMatch?.[1] === undefined ? DEFAULT_PAGE_BYTES : Number(sizeMatch[1])
  const pages = text
    .split('\n')
    .map((line) => REUSABLE.exec(line.trim()))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => Number(match[2]))
  if (pages.length === 0) return undefined
  return pages.reduce((sum, count) => sum + count, 0) * pageBytes
}

export interface AvailableMemoryInput {
  readonly platform: NodeJS.Platform
  readonly exec: ExecFn
  /** `os.freemem`, the figure used wherever `vm_stat` is not. */
  readonly freemem: () => number
}

/** Memory available for a new load, in bytes. Never throws: the OS figure is the fallback. */
export async function availableMemoryBytes(input: AvailableMemoryInput): Promise<number> {
  if (input.platform !== 'darwin') return input.freemem()
  try {
    const result = await input.exec('vm_stat', [], { timeoutMs: 3000 })
    const parsed = result.code === 0 ? parseVmStat(result.stdout) : undefined
    return parsed ?? input.freemem()
  } catch {
    return input.freemem()
  }
}
