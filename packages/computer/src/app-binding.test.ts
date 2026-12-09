import { describe, expect, it } from 'vitest'
import { createKit, snapshotResult, type Kit } from './__fixtures__/computer-kit.js'

const FINDER = { name: 'Finder', bundleId: 'com.apple.finder', pid: 5 }
const PASSWORDS = { name: '1Password', bundleId: 'com.1password.1password', pid: 3 }

const methods = (kit: Kit) => kit.calls.map((c) => c.method)
const acts = (kit: Kit) => kit.calls.filter((c) => c.method === 'act').map((c) => c.params)

async function readKit(over: Parameters<typeof createKit>[0] = {}) {
  const kit = await createKit(over)
  await kit.store.grant({ bundleId: 'com.apple.mail', name: 'Mail' }, 'always', 'act')
  return kit
}

describe('reads are bound to the approved app', () => {
  it('sends the approved pid with snapshot, ocr and capture', async () => {
    const kit = await readKit({ hasVision: true })
    await kit.run('computer_snapshot', {})
    await kit.run('computer_look', { mode: 'ocr' })
    await kit.run('computer_look', { mode: 'screenshot' })
    for (const method of ['snapshot', 'ocr', 'capture']) {
      expect(kit.calls.find((c) => c.method === method)?.params).toMatchObject({ pid: 7 })
    }
  })

  it('discards a read when the user switched apps while the approval was pending', async () => {
    const kit = await createKit({
      answer: () => {
        kit.state.front = FINDER
        return { approve: ['read'], scope: 'once' }
      },
    })
    const result = await kit.run('computer_snapshot', {})
    expect(result).toMatchObject({ ok: false })
    expect(result.content).toContain('changed')
    expect(methods(kit)).not.toContain('snapshot')
  })

  it.each([
    ['computer_snapshot', {}, 'snapshot', () => snapshotResult()],
    [
      'computer_look',
      { mode: 'ocr' },
      'ocr',
      () => ({ pid: 7, boxes: [{ text: 'Hello OCR', frame: [0, 0, 1, 1], confidence: 1 }] }),
    ],
    [
      'computer_look',
      { mode: 'screenshot' },
      'capture',
      () => ({ pid: 7, pngBase64: 'AAAA', width: 1, height: 1 }),
    ],
  ] as const)(
    'discards %s when the app changes during the read',
    async (tool, input, method, reply) => {
      const kit = await readKit({ hasVision: true })
      kit.responders[method] = (() => {
        kit.state.front = FINDER
        return reply()
      }) as never
      const result = await kit.run(tool, input)
      expect(result).toMatchObject({ ok: false })
      expect(result.content).toContain('changed')
      expect(result.content).not.toContain('Compose')
      expect(result.content).not.toContain('Hello OCR')
    },
  )

  it('discards a read when the app turns into a denied one mid-read', async () => {
    const kit = await readKit()
    kit.responders.snapshot = () => {
      kit.state.front = PASSWORDS
      return snapshotResult()
    }
    expect(await kit.run('computer_snapshot', {})).toMatchObject({
      ok: false,
      error: { code: 'policy_denied' },
    })
  })

  it('discards a read when a private window opens in the same browser mid-read', async () => {
    const kit = await createKit()
    kit.state.front = { name: 'Safari', bundleId: 'com.apple.Safari', pid: 7 }
    kit.state.title = 'Docs'
    await kit.store.grant({ bundleId: 'com.apple.Safari', name: 'Safari' }, 'always', 'read')
    kit.responders.snapshot = () => {
      kit.state.title = 'Private Browsing'
      return snapshotResult()
    }
    expect((await kit.run('computer_snapshot', {})).ok).toBe(false)
  })

  it.each(['snapshot', 'ocr', 'capture'] as const)(
    'discards a %s reply that names another pid',
    async (method) => {
      const kit = await readKit({ hasVision: true })
      kit.responders[method] = (() => ({
        ...(method === 'snapshot'
          ? snapshotResult()
          : method === 'ocr'
            ? { boxes: [{ text: 'secret', frame: [0, 0, 1, 1], confidence: 1 }] }
            : { pngBase64: 'AAAA', width: 1, height: 1 }),
        pid: 99,
      })) as never
      const tool = method === 'snapshot' ? 'computer_snapshot' : 'computer_look'
      const input = method === 'snapshot' ? {} : { mode: method === 'ocr' ? 'ocr' : 'screenshot' }
      const result = await kit.run(tool, input)
      expect(result.ok).toBe(false)
      expect(result.content).not.toContain('secret')
    },
  )

  it('passes the call signal to every helper call', async () => {
    const kit = await readKit()
    const controller = new AbortController()
    await kit.run('computer_snapshot', {}, { signal: controller.signal })
    for (const call of kit.calls) expect(call.options?.signal).toBe(controller.signal)
    expect(kit.calls.length).toBeGreaterThan(3)
  })
})

describe('after an action the follow-up read goes through the gate', () => {
  it('does not observe an app the action switched to, and says so', async () => {
    const kit = await readKit()
    await kit.run('computer_snapshot', {})
    await kit.store.grant({ bundleId: FINDER.bundleId, name: 'Finder' }, 'always', 'read')
    kit.responders.act = () => {
      kit.state.front = FINDER
      return { ok: true }
    }
    const before = kit.calls.filter((c) => c.method === 'snapshot').length
    const result = await kit.run('computer_click', { n: 1 })
    expect(result).toMatchObject({ ok: true })
    expect(result.content).toContain('switched to Finder; not observed')
    expect(kit.calls.filter((c) => c.method === 'snapshot')).toHaveLength(before)
  })

  it('never reads a denied app the action switched to', async () => {
    const kit = await readKit()
    await kit.run('computer_snapshot', {})
    kit.responders.act = () => {
      kit.state.front = PASSWORDS
      return { ok: true }
    }
    const before = methods(kit).filter((m) => m === 'snapshot' || m === 'ocr').length
    const result = await kit.run('computer_click', { n: 1 })
    expect(result.content).toContain('switched to 1Password; not observed')
    expect(methods(kit).filter((m) => m === 'snapshot' || m === 'ocr')).toHaveLength(before)
  })

  it('does not act if the app changed while the sensitive-action card was open', async () => {
    const kit = await readKit({
      answer: (request) => {
        if (request.id.startsWith('sensitive')) kit.state.front = FINDER
        return { approve: ['go'] }
      },
    })
    await kit.run('computer_snapshot', {})
    const result = await kit.run('computer_click', { n: 2 })
    expect(result.ok).toBe(false)
    expect(acts(kit)).toEqual([])
  })

  it('turns stale_node from the helper into a take-a-new-snapshot message', async () => {
    const kit = await readKit()
    await kit.run('computer_snapshot', {})
    const { HelperError } = await import('./helper-client.js')
    kit.responders.act = () => {
      throw new HelperError('remote', 'act', 'gone', 'stale_node')
    }
    const result = await kit.run('computer_click', { n: 1 })
    expect(result).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(result.content).toContain('Take a new one with computer_snapshot')
  })
  it('sends the approved pid with every action, so the helper can refuse a switched app', async () => {
    const kit = await readKit()
    await kit.run('computer_snapshot', {})
    await kit.run('computer_scroll', { dy: -3 })
    const sent = acts(kit)
    expect(sent.length).toBeGreaterThan(0)
    for (const params of sent) expect(params).toMatchObject({ pid: kit.state.front.pid })
  })

  it('turns app_changed from the helper into a not-acted message', async () => {
    const kit = await readKit()
    await kit.run('computer_snapshot', {})
    const { HelperError } = await import('./helper-client.js')
    kit.responders.act = () => {
      throw new HelperError('remote', 'act', 'moved', 'app_changed')
    }
    const result = await kit.run('computer_scroll', { dy: -3 })
    expect(result).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(result.content).toContain('Nothing was done')
  })
})

describe('clicking an OCR box', () => {
  it('rejects a box from another app or a stale look, like node clicks', async () => {
    const kit = await readKit()
    await kit.store.grant({ bundleId: FINDER.bundleId, name: 'Finder' }, 'always', 'act')
    await kit.run('computer_look', { mode: 'ocr' })
    kit.state.front = FINDER
    const result = await kit.run('computer_click', { box: 1 })
    expect(result.content).toContain('screen has changed')
    expect(acts(kit)).toEqual([])

    const old = await createKit({ clockStepMs: 200_000 })
    await old.store.grant({ bundleId: 'com.apple.mail', name: 'Mail' }, 'always', 'act')
    await old.run('computer_look', { mode: 'ocr' })
    expect((await old.run('computer_click', { box: 1 })).content).toContain('screen has changed')
  })
})

describe('one-time grants', () => {
  it('are spent when decided, so two concurrent calls cannot share one', async () => {
    const kit = await createKit({ answer: () => ({ approve: ['read'], scope: 'once' }) })
    await kit.store.grant({ bundleId: 'com.apple.mail', name: 'Mail' }, 'once', 'read')
    const [a, b] = await Promise.all([
      kit.run('computer_snapshot', {}),
      kit.run('computer_snapshot', {}),
    ])
    expect(a.ok && b.ok).toBe(true)
    expect(kit.asked).toHaveLength(1)
  })

  it('are spent even when the read then fails', async () => {
    const kit = await createKit({ answer: () => ({ approve: [] }) })
    await kit.store.grant({ bundleId: 'com.apple.mail', name: 'Mail' }, 'once', 'read')
    kit.responders.snapshot = () => {
      throw new Error('boom')
    }
    await kit.run('computer_snapshot', {})
    expect(kit.store.grants()).toEqual([])
  })
})

describe('browsers fail closed when the window title is unknown', () => {
  const safari = { name: 'Safari', bundleId: 'com.apple.Safari', pid: 4 }

  it.each([
    ['unavailable', () => Promise.reject(new Error('no AX'))],
    ['null', () => ({ app: 'Safari', title: null })],
    ['for a different app', () => ({ app: 'Mail', title: 'Inbox' })],
  ])('refuses a browser whose title is %s', async (_name, title) => {
    const kit = await createKit()
    kit.state.front = safari
    kit.responders.window_title = title
    const result = await kit.run('computer_snapshot', {})
    expect(result).toMatchObject({ ok: false, error: { code: 'policy_denied' } })
    expect(kit.asked).toHaveLength(0)
    expect(methods(kit)).not.toContain('snapshot')
  })

  it.each([
    'com.google.Chrome',
    'org.mozilla.firefox',
    'com.microsoft.edgemac',
    'com.brave.Browser',
    'company.thebrowser.Browser',
    'com.operasoftware.Opera',
    'com.vivaldi.Vivaldi',
    'org.chromium.Chromium',
  ])('refuses %s with no title', async (bundleId) => {
    const kit = await createKit()
    kit.state.front = { name: 'Browser', bundleId, pid: 4 }
    kit.state.title = null
    expect(await kit.run('computer_snapshot', {})).toMatchObject({ ok: false })
  })

  it('allows a browser whose title is known and not private', async () => {
    const kit = await createKit({ answer: () => ({ approve: ['read'], scope: 'once' }) })
    kit.state.front = safari
    kit.state.title = 'PyTorch docs'
    expect((await kit.run('computer_snapshot', {})).ok).toBe(true)
  })
})

describe('snapshot content is scrubbed', () => {
  it('hides password field values and strips secrets from other values', async () => {
    const kit = await readKit()
    kit.responders.snapshot = (p) =>
      snapshotResult(
        [
          {
            role: 'AXTextField',
            subrole: 'AXSecureTextField',
            frame: [0, 0, 9, 9],
            depth: 1,
            n: 1,
            title: 'Password',
            value: 'hunter2',
          },
          {
            role: 'AXSecureTextField',
            frame: [0, 0, 9, 9],
            depth: 1,
            n: 2,
            title: 'PIN',
            value: '4921',
          },
          {
            role: 'AXTextField',
            frame: [0, 0, 9, 9],
            depth: 1,
            n: 3,
            title: 'Notes',
            value: 'api_key=sk-abcdefghijklmnopqrstuvwx',
          },
          {
            role: 'AXStaticText',
            frame: [0, 0, 9, 9],
            depth: 1,
            value: 'token: abc123 and mail me@x.io',
          },
        ],
        p.pid,
      )
    const content = (await kit.run('computer_snapshot', {})).content
    for (const leaked of ['hunter2', '4921', 'sk-abcdefghijklmnopqrstuvwx', 'abc123']) {
      expect(content).not.toContain(leaked)
    }
    expect(content).toContain('me@x.io')
  })
})

describe('act calls are serialised', () => {
  it('does not start a second act until the first has finished', async () => {
    const kit = await readKit()
    await kit.run('computer_snapshot', {})
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let first = true
    kit.responders.act = async () => {
      if (first) {
        first = false
        await gate
      }
      return { ok: true }
    }
    const one = kit.run('computer_key', { key: 'tab' })
    const two = kit.run('computer_key', { key: 'escape' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(acts(kit)).toHaveLength(1)
    release()
    await Promise.all([one, two])
    expect(acts(kit)).toHaveLength(2)
  })

  it('keeps going after an act failed', async () => {
    const kit = await readKit()
    kit.responders.act = () => {
      throw new Error('timed out')
    }
    expect((await kit.run('computer_key', { key: 'tab' })).ok).toBe(false)
    kit.responders.act = () => ({ ok: true })
    expect((await kit.run('computer_key', { key: 'tab' })).ok).toBe(true)
  })
})

describe('paste', () => {
  it('asks when SIRUS did not set the clipboard', async () => {
    const kit = await readKit({ answer: () => ({ approve: [] }) })
    const result = await kit.run('computer_paste', {})
    expect(result).toMatchObject({ ok: false, error: { code: 'policy_denied' } })
    expect(acts(kit)).toEqual([])
  })

  it('asks when the clipboard changed since SIRUS set it', async () => {
    const kit = await readKit({ answer: () => ({ approve: [] }) })
    await kit.run('computer_clipboard_set', { text: 'plain' })
    kit.responders.clipboard_get = () => ({ text: 'something the user copied' })
    expect((await kit.run('computer_paste', {})).ok).toBe(false)
  })

  it('asks when the text SIRUS set has a line break, and not when it does not', async () => {
    const kit = await readKit({ answer: () => ({ approve: ['go'] }) })
    await kit.run('computer_clipboard_set', { text: 'a\nb' })
    kit.responders.clipboard_get = () => ({ text: 'a\nb' })
    await kit.run('computer_paste', {})
    expect(kit.asked).toHaveLength(1)
    await kit.run('computer_clipboard_set', { text: 'plain' })
    kit.responders.clipboard_get = () => ({ text: 'plain' })
    await kit.run('computer_paste', {})
    expect(kit.asked).toHaveLength(1)
    expect(acts(kit)).toHaveLength(2)
  })

  it('forgets the tracked text if a later clipboard_set fails', async () => {
    const kit = await readKit({ answer: () => ({ approve: [] }) })
    await kit.run('computer_clipboard_set', { text: 'plain' })
    kit.responders.clipboard_set = () => ({ ok: false, length: 0 })
    await kit.run('computer_clipboard_set', { text: 'other' })
    kit.responders.clipboard_get = () => ({ text: 'plain' })
    expect((await kit.run('computer_paste', {})).ok).toBe(false)
  })
})

describe('open_app matches the deny list by normalised name', () => {
  it.each([
    '1Password.app',
    '/Applications/1Password.app',
    ' 1PASSWORD ',
    '1Pass​word',
    'Keychain Access.app',
    'COM.1PASSWORD.1PASSWORD',
  ])('refuses %s', async (app) => {
    const kit = await createKit()
    expect(await kit.run('computer_open_app', { app })).toMatchObject({
      ok: false,
      error: { code: 'policy_denied' },
    })
    expect(methods(kit)).not.toContain('open_app')
  })
})
