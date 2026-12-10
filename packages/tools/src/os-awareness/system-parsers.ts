import { z } from 'zod'

export interface Battery {
  readonly percent: number
  readonly state: string
  readonly remaining: string | undefined
}

export interface PowerInfo {
  readonly source: string | undefined
  /** Undefined on a Mac with no battery. */
  readonly battery: Battery | undefined
}

const PercentSchema = z.coerce.number().int().min(0).max(100)

/** `pmset -g batt`: the power source and, when there is one, the battery. */
export function parsePower(output: string): PowerInfo {
  const source = /Now drawing from '([^']+)'/.exec(output)?.[1]
  const line = output.split('\n').find((l) => /InternalBattery|\d+%/.test(l))
  const percent = line === undefined ? undefined : /(\d{1,3})%/.exec(line)?.[1]
  const parsed = PercentSchema.safeParse(percent)
  if (line === undefined || !parsed.success) return { source, battery: undefined }
  const rest = line.slice(line.indexOf('%') + 1)
  const state = /^\s*;\s*([A-Za-z ]+?)\s*(?:;|$)/.exec(rest)?.[1] ?? 'unknown'
  const remaining = /(\d+:\d{2}) remaining/.exec(rest)?.[1]
  return { source, battery: { percent: parsed.data, state, remaining } }
}

/** `sw_vers`: `26.6.2 (25G83)`. */
export function parseMacOsVersion(output: string): string | undefined {
  const version = /ProductVersion:\s*(\S+)/.exec(output)?.[1]
  const build = /BuildVersion:\s*(\S+)/.exec(output)?.[1]
  if (version === undefined) return undefined
  return build === undefined ? version : `${version} (${build})`
}

const SecondsSchema = z.coerce.number().int().positive()

/** `sysctl -n kern.boottime`: `{ sec = 1796391301, usec = 874249 } ...`, in seconds since 1970. */
export function parseBootSeconds(output: string): number | undefined {
  const parsed = SecondsSchema.safeParse(/sec\s*=\s*(\d+)/.exec(output)?.[1])
  return parsed.success ? parsed.data : undefined
}

export function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  const parts = [
    ...(days > 0 ? [`${String(days)} day${days === 1 ? '' : 's'}`] : []),
    ...(hours > 0 ? [`${String(hours)} hour${hours === 1 ? '' : 's'}`] : []),
    ...(days === 0 ? [`${String(mins)} min`] : []),
  ]
  return parts.join(' ')
}

export interface DiskSpace {
  readonly freeBytes: number
  readonly totalBytes: number
}

const BlocksSchema = z.coerce.number().int().nonnegative()

/** `df -k -P <path>`: the last line has total and available kilobytes. */
export function parseDisk(output: string): DiskSpace | undefined {
  const line = output.trim().split('\n').at(-1)
  const fields = line?.trim().split(/\s+/) ?? []
  const total = BlocksSchema.safeParse(fields[1])
  const free = BlocksSchema.safeParse(fields[3])
  if (!total.success || !free.success || total.data === 0) return undefined
  return { totalBytes: total.data * 1024, freeBytes: free.data * 1024 }
}

export function formatBytes(bytes: number): string {
  const gb = bytes / 1024 ** 3
  return gb >= 100 ? `${String(Math.round(gb))} GB` : `${gb.toFixed(1)} GB`
}

/** `scutil --nwi`: up when an interface is listed and one route is reachable. No names are read. */
export function parseNetworkUp(output: string): boolean {
  const interfaces = /Network interfaces:\s*(\S+)/.test(output)
  return interfaces && output.includes('(Reachable)')
}

/** `defaults read -g AppleInterfaceStyle` prints `Dark`; light mode has no such key. */
export function parseAppearance(output: string, code: number | null): 'dark' | 'light' {
  return code === 0 && /^dark$/i.test(output.trim()) ? 'dark' : 'light'
}
