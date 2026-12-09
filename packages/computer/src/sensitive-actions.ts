import type { AppRef } from './deny-list.js'
import { categoryOfKey } from './key-classify.js'
import {
  inflections,
  isCjkTerm,
  labelWords,
  NEVER_SENSITIVE,
  normalizeLabel,
} from './label-text.js'

export type SensitiveCategory =
  | 'send'
  | 'delete'
  | 'submit'
  | 'pay'
  | 'settings'
  /** A key or shortcut that is not on the known-safe list. */
  | 'key'
  /** A button or link with no label at all, so nothing says what it does. */
  | 'unlabelled'
  /** Text pasted from a clipboard that SIRUS did not fill itself. */
  | 'paste'

/** What the model is about to do, as far as the classifier needs to know. */
export interface ActionDescription {
  readonly kind: 'click' | 'type' | 'key' | 'scroll' | 'focus' | 'open_app' | 'open_url' | 'paste'
  readonly app: AppRef
  /** The node being clicked or typed into. */
  readonly node?: {
    readonly role?: string
    readonly title?: string
    readonly description?: string
    readonly value?: string
    readonly roleDescription?: string
    /** Text of the control's children, such as a label inside a button. */
    readonly text?: string
  }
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

type LabelCategory = Exclude<SensitiveCategory, 'settings' | 'key' | 'unlabelled' | 'paste'>

/**
 * Words and phrases that mark a control as consequential. A single word also matches its common
 * forms (send, sending; pay, payment; delete, deleted), so a label such as "Sender", "Sent" or
 * "Payload" never matches. A phrase is consecutive words. Chinese and Japanese terms match as
 * substrings. Accents are ignored, so "Löschen" is listed as "loschen".
 */
export const SENSITIVE_WORDS: Readonly<Record<LabelCategory, readonly string[]>> = {
  send: [
    'send',
    'resend',
    'publish',
    'post',
    'tweet',
    'share',
    'forward',
    'reply all',
    'send now',
    'senden',
    'envoyer',
    'enviar',
    '送信',
    '发送',
  ],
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
    'unsubscribe',
    'loschen',
    'supprimer',
    'eliminar',
    '削除',
    '删除',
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
    'save',
    'apply',
    'allow',
    'install',
    'log in',
    'login',
    'sign in',
    'signin',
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

const ORDER: readonly LabelCategory[] = ['pay', 'delete', 'send', 'submit']

function matchesTerm(tokens: readonly string[], normalized: string, term: string): boolean {
  if (isCjkTerm(term)) return normalized.includes(term)
  const phrase = labelWords(term)
  if (phrase.length === 1) {
    const forms = new Set(inflections(phrase[0] ?? ''))
    return tokens.some((token) => !NEVER_SENSITIVE.has(token) && forms.has(token))
  }
  for (let start = 0; start + phrase.length <= tokens.length; start += 1) {
    if (phrase.every((word, offset) => tokens[start + offset] === word)) return true
  }
  return false
}

function categoryOfLabel(label: string): LabelCategory | undefined {
  const tokens = labelWords(label)
  const normalized = normalizeLabel(label)
  return ORDER.find((category) =>
    SENSITIVE_WORDS[category].some((term) => matchesTerm(tokens, normalized, term)),
  )
}

function isSettingsApp(app: AppRef): boolean {
  return (
    SETTINGS_APP_BUNDLES.includes(app.bundleId) ||
    SETTINGS_APP_NAMES.includes(app.name.toLowerCase())
  )
}

function describe(category: SensitiveCategory, subject: string): SensitiveVerdict {
  const reasons: Record<SensitiveCategory, string> = {
    send: 'sends or publishes something',
    delete: 'deletes or removes something',
    submit: 'submits or confirms something',
    pay: 'pays for or orders something',
    settings: 'changes settings',
    key: 'is not a known-safe key',
    unlabelled: 'clicks a control with no label',
    paste: 'pastes text SIRUS did not write',
  }
  return { sensitive: true, category, reason: `${subject} ${reasons[category]}` }
}

const ACT_KINDS: ReadonlySet<ActionDescription['kind']> = new Set(['click', 'type', 'key', 'paste'])
const LINE_BREAK = /[\r\n\v\f\u0085\u2028\u2029]/
const CLICKABLE_ROLES = /^(AX)?(button|link|menubutton|popupbutton|menuitem|disclosuretriangle)$/i

/** Every piece of text that says what a control does. */
function nodeTexts(node: NonNullable<ActionDescription['node']>): readonly string[] {
  return [node.title, node.description, node.value, node.roleDescription, node.text].filter(
    (text): text is string => text !== undefined && text.trim() !== '',
  )
}

function classifyClick(node: NonNullable<ActionDescription['node']>): SensitiveVerdict | undefined {
  const texts = nodeTexts(node)
  const label = texts.join(' ')
  const category = categoryOfLabel(label)
  if (category !== undefined) return describe(category, `Clicking "${label.trim()}"`)
  const hasName = [node.title, node.description, node.text].some((t) => (t ?? '').trim() !== '')
  if (!hasName && node.role !== undefined && CLICKABLE_ROLES.test(node.role)) {
    return describe('unlabelled', 'Clicking an unlabelled button or link')
  }
  return undefined
}

/**
 * Would this action send, delete, submit, pay or change settings? Such actions always ask, even
 * with an "always, act" grant. Reading, scrolling and focusing never count. Keys ask unless
 * they are on a short safe list; clicks on unlabelled buttons and links ask; pasting asks
 * unless SIRUS put the text there and it has no line break.
 */
export function classifyAction(action: ActionDescription): SensitiveVerdict {
  if (isSettingsApp(action.app) && ACT_KINDS.has(action.kind)) {
    return describe('settings', `This action in ${action.app.name}`)
  }
  if (action.kind === 'key') {
    const category = categoryOfKey(action.key ?? '')
    if (category !== undefined) return describe(category, `Pressing ${action.key ?? 'a key'}`)
  }
  if (action.kind === 'paste' && action.text === undefined) {
    return describe('paste', 'Pasting the clipboard')
  }
  if ((action.kind === 'type' || action.kind === 'paste') && action.text !== undefined) {
    if (LINE_BREAK.test(action.text)) return describe('submit', 'Typing a line break')
  }
  if (action.kind === 'click' && action.node !== undefined) {
    const verdict = classifyClick(action.node)
    if (verdict !== undefined) return verdict
  }
  return { sensitive: false }
}
