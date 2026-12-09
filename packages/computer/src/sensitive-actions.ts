import type { AppRef } from './deny-list.js'

export type SensitiveCategory = 'send' | 'delete' | 'submit' | 'pay' | 'settings'

/** What the model is about to do, as far as the classifier needs to know. */
export interface ActionDescription {
  readonly kind: 'click' | 'type' | 'key' | 'scroll' | 'focus' | 'open_app' | 'open_url' | 'paste'
  readonly app: AppRef
  /** The node being clicked or typed into. */
  readonly node?: { readonly role?: string; readonly title?: string; readonly description?: string }
  /** Text about to be typed. */
  readonly text?: string
  /** Key combination, such as `cmd+return`. */
  readonly key?: string
}

export interface SensitiveVerdict {
  readonly sensitive: boolean
  readonly category?: SensitiveCategory
  /** A short reason for the approval card. */
  readonly reason?: string
}

/**
 * Words and phrases that mark a control as consequential. Matched as whole words (a phrase is
 * consecutive words), so "Sender" or "Resend options" never match "send".
 */
export const SENSITIVE_WORDS: Readonly<
  Record<Exclude<SensitiveCategory, 'settings'>, readonly string[]>
> = {
  send: ['send', 'sending', 'publish', 'post', 'tweet', 'reply all', 'send now'],
  delete: [
    'delete',
    'remove',
    'erase',
    'trash',
    'discard',
    'destroy',
    'uninstall',
    'empty',
    'move to trash',
    'wipe',
    'reset',
  ],
  submit: [
    'submit',
    'confirm',
    'accept',
    'agree',
    'authorize',
    'approve',
    'place order',
    'sign out',
  ],
  pay: [
    'pay',
    'purchase',
    'buy',
    'checkout',
    'check out',
    'order',
    'subscribe',
    'donate',
    'transfer',
    'add to cart',
    'buy now',
  ],
}

/** Apps where any change is a settings change. */
export const SETTINGS_APP_BUNDLES: readonly string[] = [
  'com.apple.systempreferences',
  'com.apple.settings',
]
export const SETTINGS_APP_NAMES: readonly string[] = ['system settings', 'system preferences']

const ORDER: readonly Exclude<SensitiveCategory, 'settings'>[] = ['pay', 'delete', 'send', 'submit']

function words(text: string): readonly string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '')
}

function containsPhrase(tokens: readonly string[], phrase: readonly string[]): boolean {
  for (let start = 0; start + phrase.length <= tokens.length; start += 1) {
    if (phrase.every((word, offset) => tokens[start + offset] === word)) return true
  }
  return false
}

function categoryOfLabel(label: string): Exclude<SensitiveCategory, 'settings'> | undefined {
  const tokens = words(label)
  return ORDER.find((category) =>
    SENSITIVE_WORDS[category].some((phrase) => containsPhrase(tokens, words(phrase))),
  )
}

function isSettingsApp(app: AppRef): boolean {
  return (
    SETTINGS_APP_BUNDLES.includes(app.bundleId) ||
    SETTINGS_APP_NAMES.includes(app.name.toLowerCase())
  )
}

const SUBMIT_KEYS: ReadonlySet<string> = new Set(['return', 'enter'])
const DELETE_KEYS: ReadonlySet<string> = new Set(['delete', 'backspace', 'forwarddelete'])
const COMMAND_MODIFIERS: ReadonlySet<string> = new Set([
  'cmd',
  'command',
  'ctrl',
  'control',
  'meta',
])

function categoryOfKey(key: string): SensitiveCategory | undefined {
  const parts = key
    .toLowerCase()
    .split('+')
    .map((part) => part.trim())
  const last = parts.at(-1) ?? ''
  const hasCommand = parts.slice(0, -1).some((part) => COMMAND_MODIFIERS.has(part))
  if (SUBMIT_KEYS.has(last)) return 'submit'
  if (DELETE_KEYS.has(last) && hasCommand) return 'delete'
  return undefined
}

function describe(category: SensitiveCategory, subject: string): SensitiveVerdict {
  const reasons: Record<SensitiveCategory, string> = {
    send: 'sends or publishes something',
    delete: 'deletes or removes something',
    submit: 'submits or confirms something',
    pay: 'pays for or orders something',
    settings: 'changes settings',
  }
  return { sensitive: true, category, reason: `${subject} ${reasons[category]}` }
}

const ACT_KINDS: ReadonlySet<ActionDescription['kind']> = new Set(['click', 'type', 'key', 'paste'])

/**
 * Would this action send, delete, submit, pay or change settings? Such actions always ask, even
 * with an "always, act" grant. Reading, scrolling and focusing never count.
 */
export function classifyAction(action: ActionDescription): SensitiveVerdict {
  if (isSettingsApp(action.app) && ACT_KINDS.has(action.kind)) {
    return describe('settings', `This action in ${action.app.name}`)
  }
  if (action.kind === 'key' && action.key !== undefined) {
    const category = categoryOfKey(action.key)
    if (category !== undefined) return describe(category, `Pressing ${action.key}`)
  }
  if (action.kind === 'type' && action.text !== undefined && /[\r\n]/.test(action.text)) {
    return describe('submit', 'Typing a line break')
  }
  if (action.kind === 'click' && action.node !== undefined) {
    const label = [action.node.title, action.node.description].filter(Boolean).join(' ')
    const category = categoryOfLabel(label)
    if (category !== undefined) return describe(category, `Clicking "${label.trim()}"`)
  }
  return { sensitive: false }
}
