import type { LoadGuardResult } from '@sirus/runtime'

type Refusal = Extract<LoadGuardResult, { proceed: false }>

/** The runtime's refusal, plus what to do about it in this terminal (`--yes`) when that works. */
export function loadRefusalText(
  message: string,
  refusal: Pick<Refusal, 'overridable' | 'reason'>,
): string {
  if (!refusal.overridable) return message
  if (refusal.reason === 'context_reload') {
    return `${message} Re-run with --yes to allow the reload, or leave out --num-ctx to use the loaded context.`
  }
  return `${message} Re-run with --yes to allow it.`
}
