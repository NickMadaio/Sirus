import { SirusError } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { createKit, snapshotResult, type Kit } from './__fixtures__/computer-kit.js'
import {
  ClickInput,
  COMPUTER_TOOL_INTENTS,
  OpenUrlInput,
  changesApps,
  readOnlyTools,
} from './computer-tools.js'
import { HelperError } from './helper-client.js'

const methods = (kit: Kit) => kit.calls.map((c) => c.method)
/** Mail's pid in the fixture kit; every action carries the pid it was approved for. */
const MAIL_PID = 7
const acts = (kit: Kit) => kit.calls.filter((c) => c.method === 'act').map((c) => c.params)

describe('permission flow for reading', () => {
  it('asks "Allow SIRUS to use Mail?" first, then reports the screen as untrusted text', async () => {
    const kit = await createKit({ answer: () => ({ approve: ['read'], scope: 'once' }) })
    const result = await kit.run('computer_snapshot', {})
    expect(kit.asked[0]?.title).toBe("Allow SIRUS to use 'Mail'?")
    expect(result).toMatchObject({ ok: true, untrusted: true })
    expect(result.content).toContain('[2] button "Send"')
    // A grant for the session covers the next look.
    await kit.run('computer_snapshot', {})
    expect(kit.asked).toHaveLength(1)
  })

  it('does not ask again after "always", and then sends only the changes', async () => {
    const kit = await createKit({ answer: () => ({ approve: ['read'], scope: 'always' }) })
    await kit.run('computer_snapshot', {})
    kit.responders.snapshot = () =>
      snapshotResult([
        { role: 'AXButton', frame: [0, 0, 20, 10], depth: 1, n: 1, title: 'Compose' },
        { role: 'AXButton', frame: [100, 0, 20, 10], depth: 1, n: 2, title: 'Send' },
        {
          role: 'AXTextField',
          frame: [0, 20, 80, 10],
          depth: 1,
          n: 3,
          title: 'Subject',
          value: 'Hi',
        },
        { role: 'AXStaticText', frame: [0, 40, 80, 10], depth: 1, value: 'Hello' },
      ])
    const second = await kit.run('computer_snapshot', {})
    expect(kit.asked).toHaveLength(1)
    expect(second.content).toContain('1 changed')
    expect(second.content).not.toContain('Compose')
    const full = await kit.run('computer_snapshot', { full: true })
    expect(full.content).toContain('Compose')
  })

  it('refuses a user "no" without touching the app', async () => {
    const kit = await createKit({ answer: () => ({ approve: [] }) })
    const result = await kit.run('computer_snapshot', {})
    expect(result).toMatchObject({ ok: false, error: { code: 'policy_denied' } })
    expect(methods(kit)).not.toContain('snapshot')
  })

  it('never captures from a denied app, a private window, or asks about them', async () => {
    const kit = await createKit()
    kit.state.front = { name: '1Password', bundleId: 'com.1password.1password', pid: 3 }
    for (const [name, input] of [
      ['computer_snapshot', {}],
      ['computer_look', { mode: 'ocr' }],
      ['computer_look', { mode: 'screenshot' }],
      ['computer_click', { n: 1 }],
    ] as const) {
      expect(await kit.run(name, input)).toMatchObject({
        ok: false,
        error: { code: 'policy_denied' },
      })
    }
    kit.state.front = { name: 'Safari', bundleId: 'com.apple.Safari', pid: 4 }
    kit.state.title = 'Private Browsing'
    expect(await kit.run('computer_snapshot', {})).toMatchObject({
      ok: false,
      error: { code: 'policy_denied' },
    })
    expect(kit.asked).toHaveLength(0)
    for (const forbidden of ['snapshot', 'ocr', 'capture', 'act'])
      expect(methods(kit)).not.toContain(forbidden)
  })

  it('works when the window title is unavailable', async () => {
    const kit = await createKit()
    kit.responders.window_title = () => {
      throw new Error('no AX')
    }
    expect((await kit.run('computer_snapshot', {})).ok).toBe(true)
  })

  it('a read-only grant allows reading but asks again to act', async () => {
    const kit = await createKit({ answer: () => ({ approve: ['read'], scope: 'always' }) })
    await kit.run('computer_snapshot', {})
    const result = await kit.run('computer_key', { key: 'tab' })
    expect(kit.asked).toHaveLength(2)
    expect(result).toMatchObject({ ok: false, error: { code: 'policy_denied' } })
    expect(result.content).toContain('read-only')
    expect(acts(kit)).toEqual([])
  })

  it('reports a cancelled approval with its own code', async () => {
    const kit = await createKit({
      answer: () => {
        throw new SirusError('cancelled', 'stopped')
      },
    })
    expect(await kit.run('computer_snapshot', {})).toMatchObject({
      ok: false,
      error: { code: 'cancelled' },
    })
  })

  it('maps helper failures to typed tool errors', async () => {
    const kit = await createKit()
    await kit.store.grant({ bundleId: 'com.apple.mail', name: 'Mail' }, 'always', 'act')
    kit.responders.snapshot = () => {
      throw new HelperError('remote', 'snapshot', 'no AX', 'ax_not_trusted')
    }
    expect(await kit.run('computer_snapshot', {})).toMatchObject({
      ok: false,
      error: { code: 'policy_denied' },
    })
    kit.responders.frontmost = () => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw 'weird'
    }
    expect((await kit.run('computer_snapshot', {})).content).toContain('weird')
  })
})

async function actingKit(over: Parameters<typeof createKit>[0] = {}) {
  const kit = await createKit(over)
  await kit.store.grant({ bundleId: 'com.apple.mail', name: 'Mail' }, 'always', 'act')
  return kit
}

describe('acting', () => {
  it('clicks a numbered control and shows the diff', async () => {
    const kit = await actingKit()
    await kit.run('computer_snapshot', {})
    kit.responders.snapshot = () =>
      snapshotResult([
        { role: 'AXButton', frame: [0, 0, 20, 10], depth: 1, n: 1, title: 'Compose' },
        { role: 'AXButton', frame: [0, 0, 20, 10], depth: 1, n: 2, title: 'Send' },
        { role: 'AXTextField', frame: [0, 0, 20, 10], depth: 1, n: 3, title: 'Subject' },
        { role: 'AXButton', frame: [0, 0, 20, 10], depth: 1, n: 4, title: 'Cancel' },
      ])
    const result = await kit.run('computer_click', { n: 1 })
    expect(acts(kit)).toEqual([{ kind: 'click', n: 1, pid: MAIL_PID }])
    expect(result.content).toContain('Clicked [1] button "Compose"')
    expect(result.content).toContain('+ [4] button "Cancel"')
    expect(kit.asked).toHaveLength(0)
    expect(kit.sleeps).toEqual([200])
  })

  it('asks every time before Send, even with an always/act grant, and obeys "no"', async () => {
    const kit = await actingKit({ answer: () => ({ approve: [] }) })
    await kit.run('computer_snapshot', {})
    const denied = await kit.run('computer_click', { n: 2 })
    expect(denied).toMatchObject({ ok: false, error: { code: 'policy_denied' } })
    expect(acts(kit)).toEqual([])
    expect(kit.asked[0]?.items[0]?.risk).toBe('high')
    expect(kit.asked[0]?.options).toEqual(['once'])
    const kit2 = await actingKit({ answer: () => ({ approve: ['go'] }) })
    await kit2.run('computer_snapshot', {})
    await kit2.run('computer_click', { n: 2 })
    await kit2.run('computer_click', { n: 2 })
    expect(kit2.asked).toHaveLength(2)
    expect(acts(kit2)).toHaveLength(2)
  })

  it('with payments-only asks, a Send runs without a card but a payment still asks', async () => {
    const kit = await actingKit({ sensitiveAsks: 'payments', answer: () => ({ approve: ['go'] }) })
    await kit.run('computer_snapshot', {})
    await kit.run('computer_click', { n: 2 })
    expect(kit.asked).toHaveLength(0)
    expect(acts(kit)).toHaveLength(1)
    kit.responders.snapshot = () =>
      snapshotResult([
        { role: 'AXButton', frame: [0, 0, 20, 10], depth: 1, n: 1, title: 'Pay now' },
      ])
    await kit.run('computer_snapshot', {})
    await kit.run('computer_click', { n: 1 })
    expect(kit.asked).toHaveLength(1)
    expect(kit.asked[0]?.title).toMatch(/Allow this action/)
  })

  it('asks before Return and before typing a line break, not before plain keys', async () => {
    const kit = await actingKit({ answer: () => ({ approve: ['go'] }) })
    await kit.run('computer_snapshot', {})
    await kit.run('computer_key', { key: 'tab' })
    expect(kit.asked).toHaveLength(0)
    await kit.run('computer_key', { key: 'return' })
    await kit.run('computer_type', { n: 3, text: 'hello\n' })
    expect(kit.asked).toHaveLength(2)
    await kit.run('computer_type', { n: 3, text: 'plain' })
    expect(acts(kit).at(-1)).toEqual({ kind: 'type', n: 3, text: 'plain', pid: MAIL_PID })
  })

  it('every write in System Settings asks', async () => {
    const kit = await createKit({ answer: () => ({ approve: ['act', 'go'], scope: 'always' }) })
    kit.state.front = { name: 'System Settings', bundleId: 'com.apple.systempreferences', pid: 9 }
    await kit.run('computer_snapshot', {})
    await kit.run('computer_click', { n: 1 })
    expect(kit.asked.some((r) => r.title.startsWith('Allow this action'))).toBe(true)
    await kit.run('computer_paste', {})
    expect(kit.asked.filter((r) => r.title.startsWith('Allow this action'))).toHaveLength(2)
  })

  it('needs a snapshot first, and rejects stale, switched or unknown targets', async () => {
    const kit = await actingKit()
    expect(await kit.run('computer_click', { n: 1 })).toMatchObject({
      ok: false,
      error: { code: 'validation' },
    })
    await kit.run('computer_snapshot', {})
    expect((await kit.run('computer_click', { n: 99 })).content).toContain('no control [99]')
    kit.state.front = { name: 'Finder', bundleId: 'com.apple.finder', pid: 5 }
    await kit.store.grant({ bundleId: 'com.apple.finder', name: 'Finder' }, 'always', 'act')
    expect((await kit.run('computer_click', { n: 1 })).content).toContain('screen has changed')
    expect((await kit.run('computer_type', { n: 1, text: 'x' })).content).toContain(
      'screen has changed',
    )
    const old = await createKit({ clockStepMs: 200_000 })
    await old.store.grant({ bundleId: 'com.apple.mail', name: 'Mail' }, 'always', 'act')
    await old.run('computer_snapshot', {})
    expect((await old.run('computer_click', { n: 1 })).content).toContain('screen has changed')
    expect((await old.run('computer_scroll', { n: 1, dy: -3 })).ok).toBe(false)
  })

  it('reports a failed action, and the next snapshot adds OCR', async () => {
    const kit = await actingKit()
    await kit.run('computer_snapshot', {})
    kit.responders.act = () => ({ ok: false, message: 'element gone' })
    const failed = await kit.run('computer_click', { n: 1 })
    expect(failed).toMatchObject({ ok: false, error: { code: 'tool_failed' } })
    expect(failed.content).toContain('element gone')
    const again = await kit.run('computer_snapshot', {})
    expect(again.content).toContain('Text found by OCR')
    kit.responders.act = () => ({ ok: false })
    expect((await kit.run('computer_key', { key: 'tab' })).content).toContain('did not work.')
    kit.responders.ocr = () => {
      throw new Error('no screen recording')
    }
    expect((await kit.run('computer_snapshot', {})).content).toContain(
      'OCR is not available: no screen recording',
    )
  })

  it('falls back to OCR when the tree is thin and can click an OCR box', async () => {
    const kit = await actingKit()
    kit.responders.snapshot = () => snapshotResult([])
    const first = await kit.run('computer_snapshot', {})
    expect(first.content).toContain('(nothing visible)')
    expect(first.content).toContain('(b1) ocrtext "Hello OCR"')
    await kit.run('computer_click', { box: 1 })
    expect(acts(kit)).toEqual([{ kind: 'click', at: [30, 20], pid: MAIL_PID }])
    expect((await kit.run('computer_click', { box: 7 })).content).toContain('no OCR box b7')
  })

  it('needs OCR before clicking a box', async () => {
    const kit = await actingKit()
    expect((await kit.run('computer_click', { box: 1 })).content).toContain('computer_look')
  })

  it('still reports success when the follow-up snapshot fails', async () => {
    const kit = await actingKit()
    await kit.run('computer_snapshot', {})
    kit.responders.snapshot = () => {
      throw new Error('gone')
    }
    expect((await kit.run('computer_click', { n: 1 })).content).toBe(
      'Clicked [1] button "Compose".',
    )
  })

  it('scrolls the window or a control, and pastes with cmd+v', async () => {
    const kit = await actingKit()
    await kit.run('computer_snapshot', {})
    await kit.run('computer_scroll', { dy: -5 })
    await kit.run('computer_scroll', { n: 3, dx: 2 })
    await kit.run('computer_clipboard_set', { text: 'abc' })
    kit.responders.clipboard_get = () => ({ text: 'abc' })
    await kit.run('computer_paste', {})
    expect(acts(kit)).toEqual([
      { kind: 'scroll', dy: -5, pid: MAIL_PID },
      { kind: 'scroll', n: 3, dx: 2, pid: MAIL_PID },
      { kind: 'key', key: 'cmd+v', pid: MAIL_PID },
    ])
    expect((await kit.run('computer_scroll', { n: 42 })).ok).toBe(false)
  })

  it('an approval for an app covers the session, not one action', async () => {
    const kit = await createKit({ answer: () => ({ approve: ['act'], scope: 'once' }) })
    await kit.run('computer_key', { key: 'tab' })
    await kit.run('computer_key', { key: 'tab' })
    expect(kit.asked).toHaveLength(1)
  })
})

describe('looking, waiting and launching', () => {
  it('reads OCR with an optional region', async () => {
    const kit = await actingKit()
    const result = await kit.run('computer_look', { mode: 'ocr', region: [0, 0, 50, 50] })
    expect(result.content).toContain('Hello OCR')
    expect(kit.calls.find((c) => c.method === 'ocr')?.params).toEqual({
      pid: 7,
      region: [0, 0, 50, 50],
    })
  })

  it('refuses screenshots for text-only models and returns the image for vision models', async () => {
    const blind = await actingKit()
    expect(await blind.run('computer_look', { mode: 'screenshot' })).toMatchObject({
      ok: false,
      error: { code: 'unsupported' },
    })
    expect(methods(blind)).not.toContain('capture')
    const sighted = await actingKit({ hasVision: true })
    const shot = await sighted.run('computer_look', { mode: 'screenshot', region: [1, 2, 3, 4] })
    expect(shot).toMatchObject({ ok: true, untrusted: true, data: { width: 100 } })
    expect(sighted.calls.find((c) => c.method === 'capture')?.params).toEqual({
      pid: 7,
      window: true,
      marks: true,
      region: [1, 2, 3, 4],
    })
    await sighted.run('computer_look', { mode: 'screenshot' })
  })

  it('waits using the injected sleep and needs no app access', async () => {
    const kit = await createKit()
    expect((await kit.run('computer_wait', { ms: 500 })).content).toBe('Waited 500 ms.')
    expect(kit.sleeps).toEqual([500])
    expect(kit.asked).toHaveLength(0)
  })

  it('opens apps by name or bundle id but never a denied one', async () => {
    const kit = await createKit()
    expect((await kit.run('computer_open_app', { app: 'Notes' })).ok).toBe(true)
    expect((await kit.run('computer_open_app', { app: 'com.apple.Notes' })).ok).toBe(true)
    expect(kit.calls.filter((c) => c.method === 'open_app').map((c) => c.params)).toEqual([
      { name: 'Notes' },
      { bundleId: 'com.apple.Notes' },
    ])
    for (const app of ['1Password', 'com.bitwarden.desktop']) {
      expect(await kit.run('computer_open_app', { app })).toMatchObject({
        ok: false,
        error: { code: 'policy_denied' },
      })
    }
    expect(kit.calls.filter((c) => c.method === 'open_app')).toHaveLength(2)
    kit.responders.open_app = () => ({ ok: false })
    expect((await kit.run('computer_open_app', { app: 'Notes' })).ok).toBe(false)
    kit.responders.open_app = () => {
      throw new HelperError('timeout', 'open_app', 'slow')
    }
    expect(await kit.run('computer_open_app', { app: 'Notes' })).toMatchObject({
      ok: false,
      error: { code: 'timeout' },
    })
  })

  it('opens web links only, and reports failures', async () => {
    const kit = await createKit()
    expect((await kit.run('computer_open_url', { url: 'https://example.com/a' })).ok).toBe(true)
    expect(OpenUrlInput.safeParse({ url: 'file:///etc/passwd' }).success).toBe(false)
    expect(OpenUrlInput.safeParse({ url: 'javascript:alert(1)' }).success).toBe(false)
    kit.responders.open_url = () => ({ ok: false })
    expect((await kit.run('computer_open_url', { url: 'https://example.com' })).ok).toBe(false)
    kit.responders.open_url = () => {
      throw new Error('x')
    }
    expect((await kit.run('computer_open_url', { url: 'https://example.com' })).ok).toBe(false)
  })

  it('sets the clipboard and reports failures', async () => {
    const kit = await createKit()
    expect((await kit.run('computer_clipboard_set', { text: 'abc' })).content).toBe(
      'Copied 3 characters to the clipboard.',
    )
    kit.responders.clipboard_set = () => ({ ok: false, length: 0 })
    expect((await kit.run('computer_clipboard_set', { text: 'abc' })).ok).toBe(false)
    kit.responders.clipboard_set = () => {
      throw new Error('x')
    }
    expect((await kit.run('computer_clipboard_set', { text: 'abc' })).ok).toBe(false)
  })
})

describe('tool metadata', () => {
  it('tags every tool, and read-only keeps only the ones that cannot change anything', async () => {
    const kit = await createKit()
    const names = [...kit.tools.keys()]
    expect(names.sort()).toEqual(Object.keys(COMPUTER_TOOL_INTENTS).sort())
    const readOnly = readOnlyTools([...kit.tools.values()])
      .map((t) => t.spec.name)
      .sort()
    expect(readOnly).toEqual(['computer_look', 'computer_snapshot', 'computer_wait'])
    expect(readOnlyTools([{ spec: { name: 'other' } }])).toEqual([])
  })

  it('asks for confirmation on the tools that leave the machine or overwrite the clipboard', async () => {
    const kit = await createKit()
    expect(kit.tools.get('computer_open_url')).toMatchObject({
      tier: 'confirm',
      sideEffects: 'external',
    })
    expect(kit.tools.get('computer_clipboard_set')?.tier).toBe('confirm')
    expect(kit.tools.get('computer_click')?.tier).toBe('auto')
  })

  it('click needs exactly one target', () => {
    expect(ClickInput.safeParse({}).success).toBe(false)
    expect(ClickInput.safeParse({ n: 1, box: 1 }).success).toBe(false)
    expect(ClickInput.safeParse({ box: 1 }).success).toBe(true)
  })
})

describe('which calls change something', () => {
  it('counts every declared acting tool except opening an app', () => {
    for (const name of Object.keys(COMPUTER_TOOL_INTENTS)) {
      const acts = COMPUTER_TOOL_INTENTS[name] === 'act' && name !== 'computer_open_app'
      expect(changesApps(name)).toBe(acts)
    }
    expect(changesApps('computer_open_url')).toBe(true)
    expect(changesApps('computer_clipboard_set')).toBe(true)
    expect(changesApps('computer_open_app')).toBe(false)
    expect(changesApps('computer_snapshot')).toBe(false)
    expect(changesApps('not_a_tool')).toBe(false)
  })
})
