import type { TurnEvent } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { logged, report, type ActionRecord } from './computer-action-log.js'

const call = (callId: string, name: string): TurnEvent =>
  ({ type: 'tool.call', callId, name, label: name, args: {} }) as TurnEvent
const result = (callId: string, status: string, summary = 'x', message?: string): TurnEvent =>
  ({
    type: 'tool.result',
    callId,
    status,
    summary,
    untrusted: false,
    durationMs: 1,
    ...(message === undefined ? {} : { error: { code: 'tool_failed', message } }),
  }) as TurnEvent

async function* stream(events: readonly TurnEvent[]) {
  await Promise.resolve()
  yield* events
}

const record = (name: string, ok: boolean, error?: string): ActionRecord => ({ name, ok, error })

describe('logged', () => {
  it('records each tool call with its outcome and error message, and passes events on', async () => {
    const seen: TurnEvent[] = []
    const events = [
      call('1', 'computer_snapshot'),
      result('1', 'error', 'bad', 'Helper snapshot: not trusted'),
      call('2', 'computer_click'),
      result('2', 'ok'),
    ]
    const log = logged(stream(events))
    for await (const event of log.events) seen.push(event)
    expect(seen).toHaveLength(4)
    expect(log.records()).toEqual([
      record('computer_snapshot', false, 'Helper snapshot: not trusted'),
      record('computer_click', true),
    ])
  })

  it('counts a denied or cancelled call as not done', async () => {
    const log = logged(
      stream([call('1', 'computer_click'), result('1', 'denied', 'The user said no.')]),
    )
    for await (const event of log.events) expect(event).toBeDefined()
    expect(log.records()).toEqual([record('computer_click', false, 'The user said no.')])
  })
})

describe('report', () => {
  const claim = 'I changed the permission mode of my Claude session to plan.'
  const change = 'change the permission mode of my claude session to plan'

  it('leads with "Nothing was changed" and drops the claim when every call failed', () => {
    const text = report(claim, change, [
      record('computer_snapshot', false, 'not trusted'),
      record('computer_open_app', false, 'could not open'),
    ])
    expect(text.ok).toBe(false)
    expect(text.text.startsWith('Nothing was changed')).toBe(true)
    expect(text.text).toContain('2 actions failed')
    expect(text.text).toContain('computer_snapshot: error: not trusted')
    expect(text.text).not.toContain('permission mode')
  })

  it('fails, with no claim, when a change was asked for and only looking worked', () => {
    const text = report(claim, change, [record('computer_snapshot', true)])
    expect(text.ok).toBe(false)
    expect(text.text.startsWith('Nothing was changed')).toBe(true)
    expect(text.text).not.toContain('permission mode')
  })

  it('succeeds with what it saw when the request was only to look', () => {
    const text = report('Mail shows 3 unread.', 'look at my Mail inbox', [
      record('computer_snapshot', true),
    ])
    expect(text.ok).toBe(true)
    expect(text.text.startsWith('Nothing was changed')).toBe(true)
    expect(text.text).toContain('Mail shows 3 unread.')
  })

  it('does not call a request that also asks for a change read-only', () => {
    const text = report(claim, 'look at Claude and change the mode to plan', [
      record('computer_snapshot', true),
    ])
    expect(text.ok).toBe(false)
  })

  it('does not call opening an app the change that was asked for', () => {
    const text = report(claim, change, [
      record('computer_open_app', true),
      record('computer_snapshot', true),
    ])
    expect(text.text.startsWith('Nothing was changed')).toBe(true)
  })

  it('counts opening a link as a change, and a clipboard set too', () => {
    for (const name of ['computer_open_url', 'computer_clipboard_set']) {
      const text = report('Opened it.', 'open the page', [record(name, true)])
      expect(text.ok).toBe(true)
      expect(text.text.startsWith('Nothing was changed')).toBe(false)
    }
  })

  it('passes the summary through when an acting call worked, and counts the failures', () => {
    const text = report('Set to plan.', change, [
      record('computer_snapshot', true),
      record('computer_click', true),
      record('computer_key', false, 'no focus'),
    ])
    expect(text.ok).toBe(true)
    expect(text.text.startsWith('Nothing was changed')).toBe(false)
    expect(text.text).toContain('Set to plan.')
    expect(text.text).toContain('1 action failed')
    expect(text.text).toContain('computer_key: error: no focus')
    expect(text.text).toContain('computer_click: ok')
  })

  it('fails when the sub-agent made no tool call at all', () => {
    const text = report(claim, change, [])
    expect(text.ok).toBe(false)
    expect(text.text.startsWith('Nothing was changed')).toBe(true)
  })
})
