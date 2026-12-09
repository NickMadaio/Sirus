/** `expiresAt` for a model that never expires, and the stand-in when a runtime reports none. */
export const FAR_FUTURE = '9999-12-31T23:59:59.000Z'

/** Contract fields that must be positive but that a runtime did not report: 1 means unknown. */
export const UNKNOWN_CONTEXT = 1
