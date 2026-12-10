import type { BlockedSend } from './request-guard.js'

/** Requests that only report on the visit (beacons, CSP reports): refused quietly. */
const QUIET_TYPES: ReadonlySet<string> = new Set(['Ping', 'CSPViolationReport'])

/** A refused send the model must hear about: a form, a fetch, an XHR… anything but a beacon. */
export const isLoud = (send: BlockedSend): boolean =>
  send.resourceType === undefined || !QUIET_TYPES.has(send.resourceType)

const unique = (items: readonly string[]): readonly string[] => [...new Set(items)]

/** "POST to a.test, PUT to b.test" */
export const describeSends = (sends: readonly BlockedSend[]): string =>
  unique(sends.map((s) => `${s.method} to ${s.host}`)).join(', ')

/** Notes for the model about sends that were refused while nothing asked for them. */
export function sendNotes(sends: readonly BlockedSend[]): readonly string[] {
  const loud = sends.filter(isLoud)
  const quiet = sends.filter((s) => !isLoud(s))
  return [
    ...(loud.length === 0
      ? []
      : [
          `The page tried to send data (${describeSends(loud)}), and it was blocked: nothing is sent without the user's approval.`,
        ]),
    ...(quiet.length === 0
      ? []
      : [`Background reports to ${unique(quiet.map((s) => s.host)).join(', ')} were blocked.`]),
  ]
}

/** What a click says when the page tried to send something the user did not approve. */
export const clickSendRefused = (ref: string, sends: readonly BlockedSend[]): string =>
  `Clicked ${ref}, but the page tried to send data (${describeSends(sends)}), and it was blocked. Nothing was sent. The page tried to send data; ask the user first. If they want it sent, call browser_click again with ref ${ref} and postAllowed: true, and they will be asked to approve it.`

/** What typing says when the page tried to send something the user did not approve. */
export const typeSendRefused = (ref: string, sends: readonly BlockedSend[]): string =>
  `Typed into ${ref}, but the page tried to send data (${describeSends(sends)}), and it was blocked. Nothing was sent. The page tried to send data; ask the user first.`
