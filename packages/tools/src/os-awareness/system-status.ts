import { z } from 'zod'
import { defineTool, toolOk, type ToolDefinition } from '@sirus/contracts'
import { notAvailable, runChecked, runCommand, type OsAwarenessDeps } from './deps.js'
import {
  formatBytes,
  formatDuration,
  parseAppearance,
  parseBootSeconds,
  parseDisk,
  parseMacOsVersion,
  parseNetworkUp,
  parsePower,
} from './system-parsers.js'

type Probe = (deps: OsAwarenessDeps, signal: AbortSignal) => Promise<string>

const power: Probe = async (deps, signal) => {
  const info = parsePower(await runChecked(deps, 'pmset', ['-g', 'batt'], signal))
  const { battery } = info
  const source = info.source === undefined ? '' : ` Power source: ${info.source}.`
  if (battery === undefined) return `Battery: none found.${source}`
  const left = battery.remaining === undefined ? '' : `, ${battery.remaining} remaining`
  return `Battery: ${String(battery.percent)}%, ${battery.state}${left}.${source}`
}

const version: Probe = async (deps, signal) => {
  const found = parseMacOsVersion(await runChecked(deps, 'sw_vers', [], signal))
  return found === undefined ? 'macOS: unknown version' : `macOS: ${found}`
}

const uptime: Probe = async (deps, signal) => {
  const boot = parseBootSeconds(await runChecked(deps, 'sysctl', ['-n', 'kern.boottime'], signal))
  if (boot === undefined) return 'Uptime: unknown'
  const seconds = Math.max(0, Math.floor(deps.clock.now() / 1000) - boot)
  return `Uptime: ${formatDuration(seconds)}`
}

const disk: Probe = async (deps, signal) => {
  const space = parseDisk(await runChecked(deps, 'df', ['-k', '-P', deps.homeDir], signal))
  if (space === undefined) return 'Free disk space: unknown'
  return `Free disk space (home volume): ${formatBytes(space.freeBytes)} of ${formatBytes(space.totalBytes)}`
}

const network: Probe = async (deps, signal) => {
  const up = parseNetworkUp(await runChecked(deps, 'scutil', ['--nwi'], signal))
  return `Network: ${up ? 'connected' : 'not connected'}`
}

const appearance: Probe = async (deps, signal) => {
  // Light mode has no such key, so a non-zero exit is an answer, not a failure.
  const ran = await runCommand(deps, 'defaults', ['read', '-g', 'AppleInterfaceStyle'], signal)
  return `Appearance: ${parseAppearance(ran.stdout, ran.code)} mode`
}

function localTime(deps: OsAwarenessDeps): string {
  const zone = deps.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  const when = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: false,
  }).format(new Date(deps.clock.now()))
  return `Local time: ${when} (${zone})`
}

const PROBES: readonly (readonly [string, Probe])[] = [
  ['power', power],
  ['macOS version', version],
  ['uptime', uptime],
  ['disk space', disk],
  ['network', network],
  ['appearance', appearance],
]

export function createSystemStatusTool(deps: OsAwarenessDeps): ToolDefinition {
  return defineTool({
    name: 'system_status',
    description:
      'Report battery, power, macOS version, uptime, free disk space, network, time and dark mode.',
    inputSchema: z.strictObject({}),
    tier: 'auto',
    sideEffects: 'none',
    async run(_input, ctx) {
      if (deps.platform !== 'darwin') return notAvailable()
      const settled = await Promise.allSettled(PROBES.map(([, probe]) => probe(deps, ctx.signal)))
      const lines = settled.map((outcome, index) =>
        outcome.status === 'fulfilled'
          ? outcome.value
          : `${PROBES[index]?.[0] ?? 'status'}: not available right now`,
      )
      return toolOk([localTime(deps), ...lines].join('\n'))
    },
  })
}
