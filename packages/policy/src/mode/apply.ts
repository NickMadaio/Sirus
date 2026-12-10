import type { PermissionMode, PolicyDecision } from '@sirus/contracts'

/**
 * What a call is, for the permission modes. The gate decides how risky a call is; the category
 * decides which mode may relax or tighten that decision.
 */
export const CALL_CATEGORIES = [
  /** Reading the web or a page, local files in the project, memory, skills, awareness. */
  'read',
  /** Looking at an app or the screen without touching it. */
  'computer-read',
  /** A tool with no effect on anything (the time, a wait, a hand-off to a helper). */
  'harmless',
  /** Changing files. */
  'file-change',
  'shell',
  /** Clicking, typing and selecting in SIRUS's own browser. The gate asks only for a real send. */
  'browser-send',
  /** Controlling an app on the Mac. */
  'computer',
  /** `remember`: adds a note. */
  'memory-add',
  /** `update_note`: edits one. */
  'memory-edit',
  /** Any other tool that touches something. */
  'other',
] as const

export type CallCategory = (typeof CALL_CATEGORIES)[number]

/** Categories that plan mode blocks outright, whatever the gate said. */
const PLAN_BLOCKS: ReadonlySet<CallCategory> = new Set([
  'file-change',
  'shell',
  'computer',
  'memory-add',
  'memory-edit',
  'other',
])

/** Categories whose ask becomes a run in each mode (unless the call is guarded). */
const EDITS_RUNS: ReadonlySet<CallCategory> = new Set(['file-change', 'memory-add'])
const AUTO_RUNS: ReadonlySet<CallCategory> = new Set([
  'file-change',
  'shell',
  'browser-send',
  'computer',
  'memory-add',
  'memory-edit',
  'other',
])

const EVERY_TIME = 'You chose to be asked every time'
const ALLOWED = "Runs without asking, as this chat's permission mode allows"
const PLAN_ONLY = 'Plan only mode does not change anything'

const withReason = (decision: PolicyDecision, action: 'ask' | 'block', reason: string) => ({
  ...decision,
  action,
  reason,
})

function everyTime(category: CallCategory, decision: PolicyDecision): PolicyDecision {
  if (category === 'harmless' || decision.action !== 'run') return decision
  return withReason(decision, 'ask', EVERY_TIME)
}

function planOnly(category: CallCategory, decision: PolicyDecision): PolicyDecision {
  if (PLAN_BLOCKS.has(category)) return withReason(decision, 'block', PLAN_ONLY)
  // A click is a send only when the gate asked about it; a plain link is just looking.
  if (category === 'browser-send' && decision.action === 'ask') {
    return withReason(decision, 'block', PLAN_ONLY)
  }
  return decision
}

function lifting(runs: ReadonlySet<CallCategory>, category: CallCategory, guarded: boolean) {
  return (decision: PolicyDecision): PolicyDecision => {
    if (guarded || decision.action !== 'ask' || !runs.has(category)) return decision
    return { ...decision, action: 'run', reason: ALLOWED }
  }
}

/**
 * The gate's decision, as the chat's permission mode changes it. A mode may turn an ask into a
 * run, a run into an ask (`ask` mode) or a changing call into a block (`plan`); it never turns a
 * block into anything else. A `guarded` call (secrets, anything outside the project folder, a
 * command SIRUS cannot read) keeps what the gate said.
 */
export function applyMode(
  mode: PermissionMode,
  category: CallCategory,
  guarded: boolean,
  decision: PolicyDecision,
): PolicyDecision {
  if (decision.action === 'block') return decision
  if (mode === 'ask') return everyTime(category, decision)
  if (mode === 'plan') return planOnly(category, decision)
  if (mode === 'edits') return lifting(EDITS_RUNS, category, guarded)(decision)
  if (mode === 'auto') return lifting(AUTO_RUNS, category, guarded)(decision)
  return decision
}

/** The modes that would run a call as the gate decided it: for the card's "switch mode" line. */
export function modesThatRun(
  category: CallCategory,
  guarded: boolean,
  decision: PolicyDecision,
): readonly PermissionMode[] {
  return (['smart', 'edits', 'auto'] as const).filter(
    (mode) => applyMode(mode, category, guarded, decision).action === 'run',
  )
}
