import { describe, expect, it } from 'vitest'
import { createMemoryTraceSink, type ToolContext } from '@sirus/contracts'
import { DEFAULT_DENY_LIST } from './deny-list.js'
import { HelperError, type HelperClient } from './helper-client.js'
import {
  createLookAtScreenTool,
  ocrReadingOrder,
  SCREEN_PERMISSION_MESSAGE,
} from './look-at-screen.js'

const ctx: ToolContext = {
  signal: new AbortController().signal,
  turnId: 't',
  callId: 'c',
  cwd: '/',
  trace: createMemoryTraceSink(),
}

interface Front {
  name: string
  bundleId: string
  pid: number
}
const box = (text: string, x: number, y: number, confidence = 0.9) => ({
  text,
  frame: [x, y, 50, 10] as [number, number, number, number],
  confidence,
})

/** A fake helper. It never starts a process or touches the screen. */
function fakeHelper(options: {
  front?: () => Front
  title?: string | null
  screenRecording?: boolean
  /** Access appears once the helper has been asked (the user pressed Allow). */
  grantsWhenAsked?: boolean
  boxes?: ReturnType<typeof box>[]
  ocrError?: Error
}) {
  const calls: string[] = []
  const ocrParams: unknown[] = []
  const permissionParams: unknown[] = []
  const front = options.front ?? (() => ({ name: 'Notes', bundleId: 'com.apple.Notes', pid: 5 }))
  const helper = {
    closed: false,
    close: () => undefined,
    call(method: string, params?: unknown) {
      calls.push(method)
      if (method === 'ocr') ocrParams.push(params)
      if (method === 'permissions') permissionParams.push(params)
      switch (method) {
        case 'frontmost':
          return Promise.resolve(front())
        case 'window_title':
          return Promise.resolve({ app: front().name, title: options.title ?? 'Groceries' })
        case 'permissions':
          return Promise.resolve({
            accessibility: true,
            screenRecording:
              (options.screenRecording ?? true) ||
              ((params as { screen?: boolean } | undefined)?.screen === true &&
                options.grantsWhenAsked === true),
          })
        case 'ocr':
          return options.ocrError === undefined
            ? Promise.resolve({ pid: front().pid, boxes: options.boxes ?? [] })
            : Promise.reject(options.ocrError)
        default:
          return Promise.reject(new Error(`unexpected ${method}`))
      }
    },
  } as unknown as HelperClient
  return { helper, calls, ocrParams, permissionParams }
}

const toolFor = (helper: HelperClient, maxChars?: number) =>
  createLookAtScreenTool({
    helper,
    denyList: DEFAULT_DENY_LIST,
    ...(maxChars === undefined ? {} : { maxChars }),
  })

describe('look_at_screen', () => {
  it('reads the front window in reading order, as untrusted text', async () => {
    const { helper, calls } = fakeHelper({
      boxes: [
        box('world', 80, 10),
        box('hello', 10, 10),
        box('second row', 10, 40),
        box('noise', 0, 0, 0.1),
      ],
    })
    const result = await toolFor(helper).run({}, ctx)
    expect(result).toMatchObject({ ok: true, untrusted: true })
    expect(result.content).toBe(
      'Front app: Notes\nWindow title: Groceries\nText on screen (read by OCR; secrets removed):\nhello\nworld\nsecond row',
    )
    expect(calls).not.toContain('capture')
    expect(calls).not.toContain('act')
  })

  it('removes secrets and caps the length', async () => {
    const { helper } = fakeHelper({
      boxes: [
        box('password: hunter2', 0, 0),
        box('mail me at sam@example.com', 0, 20),
        box('x'.repeat(50) + ' tail', 0, 40),
      ],
    })
    const secret = await toolFor(helper).run({}, ctx)
    expect(secret.content).not.toContain('hunter2')
    expect(secret.content).not.toContain('sam@example.com')
    const short = await toolFor(helper, 10).run({}, ctx)
    expect(short.content.split('\n').at(-1)?.length).toBeLessThanOrEqual(10)
  })

  it('asks the helper for the front window only, never every window of the app', async () => {
    const { helper, ocrParams } = fakeHelper({ boxes: [] })
    await toolFor(helper).run({}, ctx)
    expect(ocrParams).toEqual([{ pid: 5, window: true }])
  })

  it('says so when nothing is readable', async () => {
    const { helper } = fakeHelper({ boxes: [] })
    expect((await toolFor(helper).run({}, ctx)).content).toContain('No readable text')
  })

  it('never captures a denied app or a private window', async () => {
    const manager = fakeHelper({
      front: () => ({ name: '1Password', bundleId: 'com.1password.1password', pid: 3 }),
    })
    const denied = await toolFor(manager.helper).run({}, ctx)
    expect(denied.content).toContain('does not look at this window')
    expect(manager.calls).not.toContain('ocr')
    expect(manager.calls).not.toContain('permissions')

    const privateWindow = fakeHelper({
      front: () => ({ name: 'Safari', bundleId: 'com.apple.Safari', pid: 9 }),
      title: 'Private Browsing',
    })
    expect((await toolFor(privateWindow.helper).run({}, ctx)).content).toContain('private browsing')
    expect(privateWindow.calls).not.toContain('ocr')
  })

  it('tells the user to grant Screen Recording, before or after the helper says no', async () => {
    const before = fakeHelper({ screenRecording: false })
    expect(await toolFor(before.helper).run({}, ctx)).toMatchObject({
      ok: false,
      error: { code: 'policy_denied', message: SCREEN_PERMISSION_MESSAGE },
    })
    expect(before.calls).not.toContain('ocr')
    const after = fakeHelper({
      ocrError: new HelperError('remote', 'ocr', 'not allowed', 'screen_not_trusted'),
    })
    expect((await toolFor(after.helper).run({}, ctx)).content).toContain('Screen Recording')
  })

  it('asks the helper for Screen Recording when it is missing, so macOS lists it', async () => {
    const missing = fakeHelper({ screenRecording: false })
    await toolFor(missing.helper).run({}, ctx)
    expect(missing.permissionParams).toEqual([{}, { screen: true }])
    expect(SCREEN_PERMISSION_MESSAGE).toContain('"SIRUS Helper"')
    expect(SCREEN_PERMISSION_MESSAGE).toContain('Screen & System Audio Recording')
    expect(SCREEN_PERMISSION_MESSAGE).toMatch(/ask again/)
    const granted = fakeHelper({
      screenRecording: false,
      grantsWhenAsked: true,
      boxes: [box('hello', 0, 0)],
    })
    expect((await toolFor(granted.helper).run({}, ctx)).content).toContain('hello')
  })

  it('passes the prompt flag only once per tool, then just reports no permission', async () => {
    const missing = fakeHelper({ screenRecording: false })
    const tool = toolFor(missing.helper)
    await tool.run({}, ctx)
    const second = await tool.run({}, ctx)
    expect(second).toMatchObject({ ok: false, error: { message: SCREEN_PERMISSION_MESSAGE } })
    expect(missing.permissionParams).toEqual([{}, { screen: true }, {}])
  })

  it('does not ask when access is already there', async () => {
    const ok = fakeHelper({ boxes: [box('hi', 0, 0)] })
    await toolFor(ok.helper).run({}, ctx)
    expect(ok.permissionParams).toEqual([{}])
  })

  it('drops the read when another app came to the front', async () => {
    let looks = 0
    const { helper } = fakeHelper({
      front: () =>
        ++looks <= 2
          ? { name: 'Notes', bundleId: 'com.apple.Notes', pid: 5 }
          : { name: 'Mail', bundleId: 'com.apple.mail', pid: 6 },
      boxes: [box('private', 0, 0)],
    })
    const result = await toolFor(helper).run({}, ctx)
    expect(result.ok).toBe(false)
    expect(result.content).not.toContain('private')
  })

  it('reports other helper failures plainly', async () => {
    const { helper } = fakeHelper({ ocrError: new Error('boom') })
    expect((await toolFor(helper).run({}, ctx)).content).toContain('Could not look at the screen')
  })

  it('orders boxes by row then column', () => {
    expect(ocrReadingOrder([box('b', 50, 0), box('a', 0, 1), box('c', 0, 30)])).toBe('a\nb\nc')
  })
})
