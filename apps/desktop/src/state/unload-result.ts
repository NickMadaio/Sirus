/** The core wants the user's yes first: another app loaded the model. */
export interface NeedsConfirm {
  readonly needsConfirm: true
  readonly message: string
}

/** How an unload ended: null when done, a reason in words, or a request to confirm. */
export type UnloadResult = string | null | NeedsConfirm

export const isNeedsConfirm = (result: UnloadResult): result is NeedsConfirm =>
  typeof result === 'object' && result !== null

/** The words to show for a result that did not end well; null when it went fine. */
export const failureText = (result: UnloadResult): string | null =>
  isNeedsConfirm(result) ? result.message : result
