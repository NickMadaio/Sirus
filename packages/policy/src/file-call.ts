import type { ToolCall, ToolDefinition } from '@sirus/contracts'
import type { Env } from './expand.js'
import type { Located, PathPolicy } from './paths.js'
import { confirmFinding, denyFinding, SAFE, type Effect, type Finding, type Part } from './risk.js'

export interface FileToolSpec {
  /** Names of the arguments that hold paths. Each may be a string or a list of strings. */
  readonly pathArgs: readonly string[]
  /** True when the tool changes the files it is given. */
  readonly write: boolean
}

export interface FileCallContext {
  readonly cwd: string
  readonly env: Env
  readonly paths: PathPolicy
  readonly tool: ToolDefinition
}

function pathValues(call: ToolCall, names: readonly string[]): readonly string[] | 'unreadable' {
  const values: string[] = []
  for (const name of names) {
    const value = call.arguments[name]
    if (value === undefined || value === null) continue
    if (typeof value === 'string') values.push(value)
    else if (Array.isArray(value) && value.every((item) => typeof item === 'string'))
      values.push(...value)
    else return 'unreadable'
  }
  return values
}

function writeFinding(located: readonly (readonly Located[])[], tool: ToolDefinition): Finding {
  const worst = located.flat()
  const blocked = worst.find((l) => l.zone === 'protected')
  const effect: Effect = {
    kind: 'write',
    paths: located.map((reading) => ({
      path: reading[0]?.lexical ?? '',
      zone: reading[0]?.unresolved === true ? 'unknown' : (reading[0]?.zone ?? 'unknown'),
    })),
  }
  if (blocked) {
    return denyFinding(
      `Blocked: ${call(tool)} would change ${blocked.reason ?? 'a protected place'} (${blocked.lexical})`,
      {
        effects: [effect],
      },
    )
  }
  const outside = worst.find((l) => l.zone !== 'workspace' || l.unresolved)
  if (outside) {
    const why = outside.viaLink
      ? `${outside.raw} is a link that leads outside this project`
      : `${outside.lexical} is outside this project`
    return confirmFinding(`Changes files outside this project: ${why}`, { effects: [effect] })
  }
  return SAFE
}

const call = (tool: ToolDefinition): string => tool.spec.name

export const OUTSIDE_READ_LINE = 'Reads a file outside your workspace'

/**
 * Reads are free only inside the workspace roots. A secret place asks (as before); anywhere else
 * asks too, so a hijacked turn cannot read the user's other files and then send them out.
 */
function readFinding(located: readonly (readonly Located[])[]): Finding {
  const secret = located.flat().find((l) => l.secret)
  if (secret) {
    return confirmFinding(`Reads ${secret.reason ?? 'a protected place'} (${secret.lexical})`, {
      sensitive: true,
      effects: [
        {
          kind: 'read-sensitive',
          paths: [],
          detail: `Reads ${secret.reason ?? 'a protected place'}`,
        },
      ],
    })
  }
  const outside = located.flat().find((l) => l.zone !== 'workspace' || l.unresolved)
  if (outside === undefined) return SAFE
  return confirmFinding(`${OUTSIDE_READ_LINE} (${outside.lexical})`, {
    effects: [{ kind: 'read-sensitive', paths: [], detail: OUTSIDE_READ_LINE }],
  })
}

/** Path rules for file tools: writes outside the project ask, writes to protected places are blocked. */
export function classifyFileCall(call: ToolCall, spec: FileToolSpec, ctx: FileCallContext): Part {
  const values = pathValues(call, spec.pathArgs)
  const floor = ctx.tool.tier
  if (values === 'unreadable' || (values.length === 0 && spec.write)) {
    const finding = confirmFinding('SIRUS could not read which file this call touches', {
      liftable: false,
    })
    return { ...finding, text: call.name, paths: [] }
  }
  const located = (values.length === 0 ? ['.'] : values).map((value) =>
    ctx.paths.locate(value, ctx.cwd, ctx.env),
  )
  const finding = spec.write ? writeFinding(located, ctx.tool) : readFinding(located)
  const tier =
    finding.tier === 'deny' || floor === 'deny'
      ? 'deny'
      : finding.tier === 'confirm' || floor === 'confirm'
        ? 'confirm'
        : 'auto'
  const reasons =
    tier !== finding.tier && floor === 'confirm'
      ? [...finding.reasons, `${call.name} always asks first`]
      : finding.reasons
  return {
    ...finding,
    tier,
    reasons,
    text: call.name,
    paths: located.map((reading) => reading[0]?.lexical ?? ''),
  }
}
