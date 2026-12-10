import type { PermissionMode, PolicyGate } from '@sirus/contracts'
import type { PolicyAssessment } from '../gate.js'
import { applyMode, modesThatRun } from './apply.js'
import { classifyCall } from './categories.js'

/** The part of the policy gate that says what a call would touch. */
export interface CallAssessor {
  assess: (...args: Parameters<PolicyGate['decide']>) => PolicyAssessment
}

/**
 * Put a chat's permission mode on top of the whole gate stack (the policy gate, the project
 * confinement, the browser's send rules). `inner` has the last word on every block: the mode only
 * relaxes an ask (or, in plan mode, blocks a change), so what the stack refuses stays refused.
 * An ask comes back naming the modes that would have run it, for the card.
 */
export function withPermissionMode(
  inner: PolicyGate,
  mode: PermissionMode,
  assessor: CallAssessor,
): PolicyGate {
  return {
    async decide(call, tool, input) {
      const decision = await inner.decide(call, tool, input)
      if (decision.action === 'block') return decision
      const { parts } = assessor.assess(call, tool, input)
      const { category, guarded } = classifyCall(call.name, tool.sideEffects, parts)
      const moded = applyMode(mode, category, guarded, decision)
      if (moded.action !== 'ask') return moded
      const runsIn = modesThatRun(category, guarded, decision).filter((other) => other !== mode)
      return runsIn.length === 0 ? moded : { ...moded, runsIn: [...runsIn] }
    },
  }
}
