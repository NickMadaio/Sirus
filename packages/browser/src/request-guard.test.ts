import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { createRequestGuard } from './request-guard.js'
import {
  DESCRIBE_FUNCTION,
  SELECT_FUNCTION,
  isSecretField,
  submitReason,
  type ElementInfo,
} from './element-info.js'

const doc = { resourceType: 'Document' as const }

function make(reasons: Record<string, string> = {}, clock = { t: 0 }) {
  const vetHost = vi.fn((host: string) => Promise.resolve(reasons[host]))
  const guard = createRequestGuard({ vetHost, now: () => clock.t })
  return { guard, vetHost, clock }
}

describe('createRequestGuard', () => {
  it('lets public pages and passive schemes through', async () => {
    const { guard } = make()
    for (const url of [
      'https://example.com/a',
      'data:text/plain,hi',
      'blob:https://x/1',
      'about:blank',
    ]) {
      expect(await guard.decide({ url, method: 'GET', resourceType: 'Image' })).toEqual({
        action: 'continue',
      })
    }
  })

  it('refuses other schemes and addresses it cannot read', async () => {
    const { guard } = make()
    expect(await guard.decide({ url: 'file:///etc/passwd', method: 'GET', ...doc })).toMatchObject({
      action: 'fail',
      reason: expect.stringContaining('file:') as string,
    })
    expect(await guard.decide({ url: 'nonsense', method: 'GET', ...doc })).toMatchObject({
      action: 'fail',
    })
  })

  it('refuses hosts the vetting refuses, including redirects and subresources, and remembers briefly', async () => {
    const { guard, vetHost, clock } = make({ 'intranet.test': 'is a private-network address' })
    const verdict = await guard.decide({
      url: 'http://intranet.test/x',
      method: 'GET',
      resourceType: 'XHR',
    })
    expect(verdict).toEqual({
      action: 'fail',
      reason: 'intranet.test was not opened: is a private-network address.',
    })
    await guard.decide({ url: 'http://intranet.test/y', method: 'GET', resourceType: 'XHR' })
    expect(vetHost).toHaveBeenCalledTimes(1)
    clock.t = 60_000
    await guard.decide({ url: 'http://intranet.test/z', method: 'GET', resourceType: 'XHR' })
    expect(vetHost).toHaveBeenCalledTimes(2)
    expect(guard.takeBlocks()).toHaveLength(1)
    expect(guard.takeBlocks()).toEqual([])
  })

  it('allows a private host the user typed, and only that one', async () => {
    const { guard } = make({ '192.168.1.5': 'private', '10.0.0.1': 'private' })
    guard.allowHosts(['192.168.1.5'])
    expect(await guard.decide({ url: 'http://192.168.1.5/', method: 'GET', ...doc })).toEqual({
      action: 'continue',
    })
    expect(await guard.decide({ url: 'http://10.0.0.1/', method: 'GET', ...doc })).toMatchObject({
      action: 'fail',
    })
    guard.allowHosts([])
    expect(await guard.decide({ url: 'http://192.168.1.5/', method: 'GET', ...doc })).toMatchObject(
      { action: 'fail' },
    )
  })

  it('blocks POST navigations until a submission is approved, but not background POSTs', async () => {
    const { guard } = make()
    const post = { url: 'https://shop.test/buy', method: 'POST' }
    expect(await guard.decide({ ...post, ...doc })).toMatchObject({
      action: 'fail',
      reason: expect.stringContaining('did not approve') as string,
    })
    expect(await guard.decide({ ...post, resourceType: 'Fetch' })).toEqual({ action: 'continue' })
    guard.allowPost(true)
    expect(await guard.decide({ ...post, ...doc })).toEqual({ action: 'continue' })
    guard.allowPost(false)
    expect(await guard.decide({ ...post, ...doc })).toMatchObject({ action: 'fail' })
  })
})

const info = (over: Partial<ElementInfo>): ElementInfo => ({
  tag: 'div',
  type: '',
  role: '',
  autocomplete: '',
  disabled: false,
  inForm: false,
  dataMethod: '',
  href: null,
  editable: false,
  ...over,
})

describe('submitReason and isSecretField', () => {
  it('finds the ways a click sends something', () => {
    expect(submitReason(info({ tag: 'button', inForm: true }))).toBe('a submit button')
    expect(submitReason(info({ tag: 'button', type: 'submit', inForm: true }))).toBe(
      'a submit button',
    )
    expect(submitReason(info({ tag: 'input', type: 'image' }))).toBe('a submit button')
    expect(submitReason(info({ tag: 'a', href: '/x', dataMethod: 'delete' }))).toBe(
      'a link that sends data',
    )
    expect(submitReason(info({ tag: 'a', href: ' JavaScript:go()' }))).toBe(
      'a link that runs a script',
    )
  })

  it('leaves plain clicks alone', () => {
    expect(submitReason(info({ tag: 'button', type: 'button', inForm: true }))).toBeUndefined()
    expect(submitReason(info({ tag: 'button' }))).toBeUndefined()
    expect(submitReason(info({ tag: 'a', href: '/next' }))).toBeUndefined()
  })

  it('refuses passwords, one-time codes and files', () => {
    expect(isSecretField(info({ tag: 'input', type: 'password' }))).toBe(true)
    expect(isSecretField(info({ tag: 'input', autocomplete: 'new-password' }))).toBe(true)
    expect(isSecretField(info({ tag: 'input', autocomplete: 'one-time-code' }))).toBe(true)
    expect(isSecretField(info({ tag: 'input', type: 'file' }))).toBe(true)
    expect(isSecretField(info({ tag: 'input', type: 'text' }))).toBe(false)
  })
})

describe('page functions', () => {
  const compile = (source: string, sandbox: object = {}) =>
    runInNewContext(`(${source})`, sandbox) as (this: unknown, ...args: unknown[]) => unknown

  it('describes an element', () => {
    const el = {
      tagName: 'BUTTON',
      form: {},
      disabled: false,
      isContentEditable: false,
      getAttribute: (name: string) => (name === 'type' ? 'SUBMIT' : null),
      closest: () => null,
    }
    expect(compile(DESCRIBE_FUNCTION).call(el)).toMatchObject({
      tag: 'button',
      type: 'submit',
      inForm: true,
      href: null,
    })
  })

  it('picks a select option by value, label or lower-case label', () => {
    const options = [
      { value: 'a', text: ' Apple ' },
      { value: 'b', text: 'Banana' },
    ]
    const make = () => ({ tagName: 'SELECT', options, value: '', dispatchEvent: vi.fn() })
    const run = compile(SELECT_FUNCTION, {
      Event: class {
        constructor(public type: string) {}
      },
    })
    expect(run.call(make(), 'b')).toEqual({ ok: true, label: 'Banana' })
    expect(run.call(make(), 'Apple')).toEqual({ ok: true, label: 'Apple' })
    expect(run.call(make(), 'banana')).toEqual({ ok: true, label: 'Banana' })
    expect(run.call(make(), 'kiwi')).toEqual({
      ok: false,
      reason: 'No such option.',
      options: ['Apple', 'Banana'],
    })
    expect(run.call({ tagName: 'DIV' }, 'a')).toMatchObject({ ok: false })
  })
})
