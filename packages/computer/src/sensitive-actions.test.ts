import { describe, expect, it } from 'vitest'
import { classifyAction, type ActionDescription } from './sensitive-actions.js'

const mail = { bundleId: 'com.apple.mail', name: 'Mail' }
const click = (title: string, description?: string): ActionDescription => ({
  kind: 'click',
  app: mail,
  node: { role: 'AXButton', title, ...(description === undefined ? {} : { description }) },
})

describe('classifyAction: buttons', () => {
  it.each([
    ['Send', 'send'],
    ['Send Now', 'send'],
    ['Publish', 'send'],
    ['Delete', 'delete'],
    ['Move to Trash', 'delete'],
    ['Empty Trash...', 'delete'],
    ['Remove account', 'delete'],
    ['Submit', 'submit'],
    ['Confirm', 'submit'],
    ['Place Order', 'pay'],
    ['Pay $20.00', 'pay'],
    ['Buy', 'pay'],
    ['Check out', 'pay'],
  ])('flags "%s" as %s', (label, category) => {
    expect(classifyAction(click(label))).toMatchObject({ sensitive: true, category })
  })

  it.each(['Sender', 'Resend options', 'Sent', 'Payload', 'Compose', 'Reply', 'Search', 'Cancel'])(
    'does not flag "%s"',
    (label) => {
      expect(classifyAction(click(label)).sensitive).toBe(false)
    },
  )

  it('reads the description too, case-insensitively', () => {
    expect(classifyAction(click('', 'DELETE message')).category).toBe('delete')
    expect(classifyAction(click('OK', 'send')).category).toBe('send')
  })

  it('prefers pay over send when both appear', () => {
    expect(classifyAction(click('Pay and send')).category).toBe('pay')
  })

  it('does not flag a click with no node information', () => {
    expect(classifyAction({ kind: 'click', app: mail }).sensitive).toBe(false)
  })

  it('ignores a field value such as typed text', () => {
    const typed: ActionDescription = {
      kind: 'type',
      app: mail,
      node: { title: 'Subject' },
      text: 'Please delete and send this',
    }
    expect(classifyAction(typed).sensitive).toBe(false)
  })
})

describe('classifyAction: keys and typing', () => {
  it.each([
    ['cmd+return', 'submit'],
    ['Return', 'submit'],
    ['enter', 'submit'],
    ['cmd+delete', 'delete'],
    ['ctrl+backspace', 'delete'],
  ])('flags key %s as %s', (key, category) => {
    expect(classifyAction({ kind: 'key', app: mail, key })).toMatchObject({ category })
  })

  it.each(['cmd+c', 'tab', 'escape', 'delete', 'down'])('does not flag key %s', (key) => {
    expect(classifyAction({ kind: 'key', app: mail, key }).sensitive).toBe(false)
  })

  it('flags typed text containing a line break', () => {
    expect(classifyAction({ kind: 'type', app: mail, text: 'hello\n' }).category).toBe('submit')
    expect(classifyAction({ kind: 'type', app: mail, text: 'hello' }).sensitive).toBe(false)
  })
})

describe('classifyAction: settings apps', () => {
  const settings = { bundleId: 'com.apple.systempreferences', name: 'System Settings' }

  it('flags every write in System Settings', () => {
    for (const kind of ['click', 'type', 'key', 'paste'] as const) {
      expect(classifyAction({ kind, app: settings, text: 'x', key: 'tab' })).toMatchObject({
        sensitive: true,
        category: 'settings',
      })
    }
  })

  it('lets reads and scrolling through, and matches by name too', () => {
    expect(classifyAction({ kind: 'scroll', app: settings }).sensitive).toBe(false)
    expect(classifyAction({ kind: 'focus', app: settings }).sensitive).toBe(false)
    const byName = { bundleId: 'x', name: 'System Preferences' }
    expect(classifyAction({ kind: 'click', app: byName }).category).toBe('settings')
  })
})
