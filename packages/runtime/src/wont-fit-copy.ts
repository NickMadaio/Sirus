import { formatBytes } from './format-bytes.js'

/** A smaller installed model that would fit where the asked-for one does not. */
export interface SmallerChoice {
  readonly name: string
  readonly neededBytes: number
}

export interface WontFitCopy {
  readonly model: string
  readonly neededBytes: number
  readonly roomBytes: number
  /** Loaded models SIRUS did not load (another app's): never unloaded by SIRUS. */
  readonly others: readonly string[]
  /** Models SIRUS loaded whose unloading would make room. */
  readonly unloadable: readonly string[]
  readonly smaller?: SmallerChoice | undefined
}

/** The numbers: how much it needs against how much is free. */
export const needsVersusFree = (model: string, needed: number, room: number): string =>
  `${model} needs about ${formatBytes(needed)}, but only ${formatBytes(room)} is free.`

/** The way out, in order: what SIRUS may free, what it will not touch, what would fit instead. */
function wayOut(copy: WontFitCopy): string {
  const parts: string[] = []
  if (copy.unloadable.length > 0) {
    parts.push(`SIRUS loaded ${copy.unloadable.join(', ')}, so you can unload it and try again.`)
  }
  if (copy.others.length > 0) {
    parts.push(
      `${copy.others.join(', ')} ${copy.others.length === 1 ? 'was' : 'were'} loaded by another app, and SIRUS will not unload another app's models.`,
    )
  } else if (copy.unloadable.length === 0) {
    parts.push("SIRUS will not unload another app's models.")
  }
  if (copy.smaller !== undefined) {
    parts.push(
      `${copy.smaller.name} is installed and fits (about ${formatBytes(copy.smaller.neededBytes)}).`,
    )
  } else if (copy.unloadable.length === 0) {
    parts.push('Close something or choose a smaller model.')
  }
  return parts.join(' ')
}

/** The one refusal text for a load that does not fit; every surface says it the same way. */
export function wontFitText(copy: WontFitCopy): string {
  return `${needsVersusFree(copy.model, copy.neededBytes, copy.roomBytes)} ${wayOut(copy)}`
}
