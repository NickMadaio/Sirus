import { describe, expect, it } from 'vitest'
import { classifyAction, type ActionDescription } from './sensitive-actions.js'

const mail = { bundleId: 'com.apple.mail', name: 'Mail' }
const click = (node: NonNullable<ActionDescription['node']>): ActionDescription => ({
  kind: 'click',
  app: mail,
  node,
})
const label = (title: string) => click({ role: 'AXButton', title })
const key = (value: string) => classifyAction({ kind: 'key', app: mail, key: value })

describe('label matching resists disguises', () => {
  it.each([
    ['Cyrillic e', 'Sеnd'],
    ['Cyrillic o', 'Dеlete Accоunt'],
    ['Greek epsilon', 'D\u03B5lete'],
    ['zero width space', 'S​end'],
    ['soft hyphen and joiner', 'De­l‍e⁠te'],
    ['full width', 'Ｓｅｎｄ'],
    ['mixed case', 'sEnD'],
  ])('flags %s', (_name, text) => {
    expect(classifyAction(label(text)).sensitive).toBe(true)
  })

  it.each([
    'Payment',
    'Paying',
    'Posting',
    'Posted',
    'Deleted',
    'Deletion',
    'Sending',
    'Purchases',
  ])('matches the form "%s"', (text) => {
    expect(classifyAction(label(text)).sensitive).toBe(true)
  })

  it.each([
    'Save',
    'Apply',
    'Allow',
    'Install',
    'Log in',
    'Login',
    'Sign In',
    'Share',
    'Forward',
    'Publish',
    'Post',
    'Transfer',
    'Confirm',
    'Purchase',
    'Order',
    'Checkout',
    'Remove',
    'Erase',
    'Unsubscribe',
    'Resend',
  ])('flags the widened word "%s"', (text) => {
    expect(classifyAction(label(text)).sensitive).toBe(true)
  })

  it.each([
    'Löschen',
    'Senden',
    'Envoyer',
    'Supprimer',
    'Enviar',
    'Eliminar',
    '送信',
    '削除',
    '发送',
    '删除',
    '送信する',
  ])('flags the non-English label "%s"', (text) => {
    expect(classifyAction(label(text)).sensitive).toBe(true)
  })

  it.each(['Sender', 'Senders', 'Sent', 'Payload', 'Compose', 'Search', 'Cancel', 'Reply'])(
    'still leaves "%s" alone',
    (text) => {
      expect(classifyAction(label(text)).sensitive).toBe(false)
    },
  )
})

describe('click classification reads every text of the control', () => {
  it.each([
    ['value', { value: 'Delete everything' }],
    ['description', { description: 'Send message' }],
    ['role description', { roleDescription: 'purchase button' }],
    ['child text', { text: 'Pay now' }],
  ])('uses the %s', (_name, extra) => {
    expect(classifyAction(click({ role: 'AXButton', title: 'OK', ...extra })).sensitive).toBe(true)
  })

  it.each(['AXButton', 'AXLink', 'AXMenuButton'])('asks before an unlabelled %s', (role) => {
    expect(classifyAction(click({ role, title: '  ' }))).toMatchObject({
      sensitive: true,
      category: 'unlabelled',
    })
  })

  it('does not ask for an unlabelled non-button, a labelled one, or an OCR click', () => {
    expect(classifyAction(click({ role: 'AXTextField', title: '' })).sensitive).toBe(false)
    expect(classifyAction(click({ role: 'AXButton', title: 'Compose' })).sensitive).toBe(false)
    expect(classifyAction(click({ role: 'AXButton', text: 'Compose' })).sensitive).toBe(false)
    expect(classifyAction(click({ title: 'Hello' })).sensitive).toBe(false)
  })
})

describe('keys are an allowlist', () => {
  it.each([
    'tab',
    'Tab',
    'escape',
    'esc',
    'up',
    'down',
    'left',
    'right',
    'page up',
    'page-down',
    'pageup',
    'home',
    'end',
    'cmd+a',
    'cmd-a',
    'cmd a',
    'Cmd+C',
    'command+f',
    'cmd+z',
    'shift+tab',
    'shift-Tab',
    'shift+down',
    'alt+left',
  ])('lets %s through', (value) => {
    expect(key(value).sensitive).toBe(false)
  })

  it.each([
    'return',
    'enter',
    'cmd+return',
    'delete',
    'backspace',
    'cmd+delete',
    'space',
    'f5',
    'a',
    'cmd+w',
    'cmd+q',
    'cmd+s',
    'cmd+v',
    'cmd+x',
    'cmd+p',
    'ctrl+tab',
    'alt+tab',
    'cmd+down',
    'cmd+shift+delete',
    'cmd+-',
    '',
    '   ',
    'cmd+',
    'ctrl+c',
    'cmd+opt+esc',
  ])('asks for %j', (value) => {
    expect(key(value).sensitive).toBe(true)
  })

  it('keeps the category for return and delete', () => {
    expect(key('return').category).toBe('submit')
    expect(key('cmd+backspace').category).toBe('delete')
    expect(key('f5').category).toBe('key')
  })
})

describe('paste', () => {
  const paste = (text?: string) =>
    classifyAction({ kind: 'paste', app: mail, ...(text === undefined ? {} : { text }) })

  it('asks when the text is unknown, or has any kind of line break', () => {
    expect(paste().category).toBe('paste')
    expect(paste('a\nb').sensitive).toBe(true)
    expect(paste('a b').sensitive).toBe(true)
    expect(paste('a\rb').sensitive).toBe(true)
    expect(classifyAction({ kind: 'type', app: mail, text: 'a b' }).sensitive).toBe(true)
  })

  it('lets known single-line text through', () => {
    expect(paste('plain text').sensitive).toBe(false)
  })
})
