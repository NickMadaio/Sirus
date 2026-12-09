/** Whether the computer skill can run, and if not, a sentence the user can act on. */
export type ComputerAvailability =
  { readonly available: true } | { readonly available: false; readonly reason: string }

export const COMPUTER_OFF_MESSAGE =
  'Computer use is off. Turn on "Let SIRUS use apps on this Mac" in Settings, or start with --computer.'

export const COMPUTER_PLATFORM_MESSAGE = 'Computer use is only available on macOS for now.'

/** macOS only, and only when the user switched it on. */
export function computerAvailability(
  enabled: boolean,
  platform: NodeJS.Platform,
): ComputerAvailability {
  if (platform !== 'darwin') return { available: false, reason: COMPUTER_PLATFORM_MESSAGE }
  if (!enabled) return { available: false, reason: COMPUTER_OFF_MESSAGE }
  return { available: true }
}
