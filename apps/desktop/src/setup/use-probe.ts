import type { SetupClient } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { messageOf } from './use-async.js'

/** What the row of one model shows about the probe the user asked for. */
export type ProbeFeedback =
  | { readonly kind: 'working'; readonly loading: boolean }
  | { readonly kind: 'ask'; readonly message: string }
  | { readonly kind: 'note'; readonly message: string }
  | { readonly kind: 'error'; readonly message: string }

export interface ProbeControl {
  /** The feedback for a model, or undefined when the user has not asked about it. */
  readonly feedbackFor: (model: string) => ProbeFeedback | undefined
  readonly probe: (model: string, allowLoad: boolean) => void
  readonly dismiss: (model: string) => void
}

/**
 * Asks the core to probe one model and keeps what the user sees honest: a working state from the
 * click until the answer, then the answer in words (started, asking first, nothing to do, refused,
 * or a readable error). Only the last model asked about has feedback.
 */
export function useProbe(setup: SetupClient, reload: () => void): ProbeControl {
  const [feedback, setFeedback] = useState<{
    readonly model: string
    readonly value: ProbeFeedback
  } | null>(null)

  const show = (model: string, value: ProbeFeedback): void => {
    setFeedback({ model, value })
  }
  const probe = (model: string, allowLoad: boolean): void => {
    show(model, { kind: 'working', loading: allowLoad })
    setup.probe({ model, allowLoad }).then(
      (result) => {
        if (result.status === 'needs_consent') show(model, { kind: 'ask', message: result.message })
        else if (result.status === 'refused')
          show(model, { kind: 'error', message: result.message })
        else if (result.status === 'nothing_to_do')
          show(model, { kind: 'note', message: result.message })
        else show(model, { kind: 'note', message: result.message })
        reload()
      },
      (error: unknown) => {
        show(model, { kind: 'error', message: messageOf(error) })
      },
    )
  }
  return {
    feedbackFor: (model) => (feedback?.model === model ? feedback.value : undefined),
    probe,
    dismiss: (model) => {
      if (feedback?.model === model) setFeedback(null)
    },
  }
}
