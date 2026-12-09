import type { Redirect } from '../shell/types.js'
import { confirmFinding, denyFinding, mergeFindings, SAFE, type Finding } from '../risk.js'
import type { CommandContext } from './args.js'
import { locateOperands, mutationFinding, readFinding } from './operands.js'

const WRITE_OPS = new Set(['>', '>>', '>|', '&>', '&>>', '<>', '>&'])
const HARMLESS_TARGETS = /^\/dev\/(null|stdout|stderr|tty|fd\/\d+)$/

/** A redirect that only duplicates or closes a file descriptor (`2>&1`, `>&-`). */
function isDescriptorCopy(redirect: Redirect): boolean {
  return (redirect.op === '>&' || redirect.op === '<&') && /^(\d+|-)$/.test(redirect.target.text)
}

function writeFinding(redirect: Redirect, ctx: CommandContext): Finding {
  const target = redirect.target.text
  if (HARMLESS_TARGETS.test(target)) return SAFE
  if (redirect.target.dynamic) {
    return confirmFinding('Writes to a file whose name is computed', { liftable: false })
  }
  if (target.startsWith('/dev/')) {
    return denyFinding(`Blocked: writing straight to a device (${target}) is never allowed`)
  }
  const finding = mutationFinding(locateOperands([target], ctx), {
    kind: 'write',
    reason: `Writes to ${target}`,
  })
  return { ...finding, liftable: false }
}

/** Findings for every redirect: writes ask (or are blocked), reads of protected files ask. */
export function redirectFinding(redirects: readonly Redirect[], ctx: CommandContext): Finding {
  const findings = redirects.map((redirect) => {
    if (isDescriptorCopy(redirect)) return SAFE
    if (WRITE_OPS.has(redirect.op)) return writeFinding(redirect, ctx)
    if (redirect.op === '<' && !redirect.target.dynamic) {
      return readFinding(locateOperands([redirect.target.text], ctx))
    }
    return SAFE
  })
  return mergeFindings(findings)
}
