import type { Located } from '../paths.js'
import type { Effect, EffectKind, EffectPath, Finding } from '../risk.js'
import { confirmFinding, denyFinding, SAFE } from '../risk.js'
import type { CommandContext } from './args.js'

/** Every operand located; each entry holds the best reading first, then worst-case readings. */
export function locateOperands(
  operands: readonly string[],
  ctx: CommandContext,
): readonly (readonly Located[])[] {
  return operands.map((operand) => ctx.paths.locate(operand, ctx.cwd, ctx.env))
}

export function effectPath(located: Located): EffectPath {
  return { path: located.lexical, zone: located.unresolved ? 'unknown' : located.zone }
}

const WRITE_VERB: Readonly<Partial<Record<EffectKind, string>>> = {
  delete: 'deleting',
  move: 'moving',
  write: 'changing',
  permissions: 'changing permissions on',
  copy: 'copying into',
}

interface MutationOptions {
  readonly kind: EffectKind
  readonly recursive?: boolean
  /** Reason shown for the confirm tier. */
  readonly reason: string
}

/** Findings for commands that change the given paths: deny in protected places, else confirm. */
export function mutationFinding(
  readings: readonly (readonly Located[])[],
  options: MutationOptions,
): Finding {
  const verb = WRITE_VERB[options.kind] ?? 'changing'
  const effect: Effect = {
    kind: options.kind,
    paths: readings.flatMap((reading) => (reading[0] ? [effectPath(reading[0])] : [])),
    ...(options.recursive === true ? { recursive: true } : {}),
  }
  const wipes =
    options.kind === 'delete' ||
    options.kind === 'move' ||
    (options.kind === 'permissions' && options.recursive === true)
  const blocked = readings
    .flat()
    .find((located) => located.zone === 'protected' || (wipes && located.containsProtected))
  if (blocked) {
    const what = blocked.reason ?? 'a protected place'
    return denyFinding(`Blocked: ${verb} ${what} (${blocked.lexical}) is never allowed`, {
      effects: [effect],
    })
  }
  return confirmFinding(options.reason, { effects: [effect] })
}

/** Reading protected places (credentials, keychains) needs a yes; other reads are fine. */
export function readFinding(readings: readonly (readonly Located[])[]): Finding {
  const touched = readings.flat().filter((located) => located.secret)
  if (touched.length === 0) return SAFE
  const [first] = touched
  if (first === undefined) return SAFE
  const effect: Effect = {
    kind: 'read-sensitive',
    paths: touched.map(effectPath),
    detail: `Reads ${first.reason ?? 'a protected place'}`,
  }
  return confirmFinding(`Reads ${first.reason ?? 'a protected place'} (${first.lexical})`, {
    effects: [effect],
    sensitive: true,
  })
}

/** A file operand whose value depends on something SIRUS cannot see (an unset variable, `$(...)`). */
export function unresolvedFinding(readings: readonly (readonly Located[])[]): Finding {
  return readings.some((reading) => reading[0]?.unresolved === true)
    ? confirmFinding('Reads a file whose name SIRUS cannot work out')
    : SAFE
}
