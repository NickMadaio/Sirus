import { COMPUTER_OFF_MESSAGE, type ComputerAvailability } from './computer-availability.js'
import type { ConcreteSkill } from './config.js'

const ON_HINT =
  'When the user wants something done inside an app on their Mac (change a setting, click, ' +
  'type, open or operate an app), call the use_computer tool with their request. Do not ' +
  'tell them to do it by hand, and do not say you cannot. Never tell the user an action ' +
  'succeeded unless the use_computer log shows a successful click, type, key or scroll; ' +
  'if it says nothing was changed, say so plainly, with the reason it gives.'

const OFF_HINT =
  "SIRUS can use apps on the user's Mac (click, type, change settings in an app), but it is " +
  'switched off. When the user wants something done inside an app, say that SIRUS can do it ' +
  'once they turn on "Let SIRUS use apps on this Mac" in Settings, under Computer use. ' +
  'Do not tell the user to do it by hand.'

/**
 * A line for the system prompt of a chat or research turn, which has no computer tools of its
 * own: how to get an app task done when computer use is on, or what to tell the user when it is
 * off. Nothing off a Mac, or for a skill that has its own tools.
 */
export function computerHint(
  skill: ConcreteSkill,
  availability: ComputerAvailability | undefined,
): string | undefined {
  if (availability === undefined || (skill !== 'chat' && skill !== 'research')) return undefined
  if (availability.available) return ON_HINT
  return availability.reason === COMPUTER_OFF_MESSAGE ? OFF_HINT : undefined
}
