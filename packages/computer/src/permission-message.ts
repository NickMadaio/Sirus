/** Where the user fixes a missing macOS permission: the page that already has Grant and Reset. */
const FIX =
  'Tell the user to open SIRUS Settings › Permissions & access and press Grant ' +
  '(or "Reset and ask again" if it already looks on, which happens after SIRUS was rebuilt), then ask again. ' +
  'Do not invent other steps.'

const ACCESSIBILITY =
  'SIRUS Helper is not allowed to control apps: macOS has not granted it Accessibility. ' +
  `Nothing was changed. ${FIX}`

const SCREEN_RECORDING =
  'SIRUS Helper is not allowed to see the screen: macOS has not granted it Screen Recording. ' +
  `Nothing was changed. ${FIX}`

/** What each helper code that means "macOS has not allowed this" tells the user. */
const BY_CODE: Readonly<Record<string, string>> = {
  ax_not_trusted: ACCESSIBILITY,
  screen_not_trusted: SCREEN_RECORDING,
  screen_recording_denied: SCREEN_RECORDING,
}

/** A clear message for a helper permission code, or undefined for any other code. */
export function permissionMessage(helperCode: string | undefined): string | undefined {
  return helperCode === undefined ? undefined : BY_CODE[helperCode]
}

/** The same message for a permission check that came back without a grant. */
export const ACCESSIBILITY_MISSING_MESSAGE = ACCESSIBILITY
