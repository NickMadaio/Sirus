import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import {
  ACTIVE_FUNCTION,
  DESCRIBE_FUNCTION,
  SELECT_FUNCTION,
  classifyClick,
  isSecretField,
  searchScope,
  type ElementInfo,
} from './element-info.js'
import { elementInfo as info } from './test-elements.js'

describe('isSecretField', () => {
  it('refuses passwords, one-time codes, card fields and files', () => {
    for (const over of [
      { type: 'password' },
      { type: 'file' },
      { autocomplete: 'new-password' },
      { autocomplete: 'one-time-code' },
      { autocomplete: 'cc-number' },
      { autocomplete: 'billing cc-csc' },
    ]) {
      expect(isSecretField(info({ tag: 'input', ...over }))).toBe(true)
    }
  })

  it.each([
    ['name', 'user_password'],
    ['id', 'passcode'],
    ['ariaLabel', 'Enter PWD'],
    ['label', 'One-time OTP'],
    ['label', '2FA code'],
    ['name', 'cvv'],
    ['name', 'card_cvc'],
    ['label', 'Security code'],
    ['label', 'Card number'],
    ['name', 'cardnumber'],
    ['label', 'Your PIN'],
  ])('refuses a field whose %s is %s', (field, value) => {
    expect(isSecretField(info({ tag: 'input', type: 'text', [field]: value }))).toBe(true)
  })

  it('types into ordinary fields', () => {
    for (const over of [
      { name: 'q' },
      { label: 'Search' },
      { label: 'Pinball scores' },
      { autocomplete: 'email' },
    ]) {
      expect(isSecretField(info({ tag: 'input', type: 'text', ...over }))).toBe(false)
    }
  })
})

describe('classifyClick', () => {
  const page = 'https://shop.test/list'

  it('lets a plain link on the same site go without asking', () => {
    expect(classifyClick(info({ tag: 'a', linkUrl: 'https://shop.test/item/1' }), page)).toEqual({
      kind: 'plain-link',
    })
    expect(
      classifyClick(info({ tag: 'span', linkUrl: 'https://www.shop.test/item/1' }), page),
    ).toEqual({ kind: 'plain-link' })
  })

  it('asks for links elsewhere, links that send data and script links', () => {
    expect(classifyClick(info({ tag: 'a', linkUrl: 'https://other.test/' }), page)).toMatchObject({
      kind: 'ask',
      what: 'a link to another site (other.test)',
    })
    expect(
      classifyClick(info({ tag: 'a', linkUrl: 'https://shop.test/x', dataMethod: 'delete' }), page),
    ).toMatchObject({ kind: 'ask', what: 'a link that sends data' })
    expect(
      classifyClick(info({ tag: 'a', href: ' JavaScript:go()', linkUrl: 'javascript:go()' }), page),
    ).toMatchObject({ kind: 'ask', what: 'a link that runs a script' })
  })

  it('asks for every button, naming where a form would go', () => {
    const form = { method: 'post', action: 'https://pay.test/charge' }
    expect(classifyClick(info({ tag: 'button', inForm: true, form }), page)).toEqual({
      kind: 'submit',
      scope: { method: 'POST', host: 'pay.test' },
      label: '',
    })
    expect(
      classifyClick(info({ tag: 'input', type: 'image', inForm: true, form, label: 'Pay' }), page),
    ).toMatchObject({ kind: 'submit', label: 'Pay' })
    expect(classifyClick(info({ tag: 'button', type: 'button', label: 'More' }), page)).toEqual({
      kind: 'ask',
      what: 'a button',
      label: 'More',
    })
    expect(classifyClick(info({ tag: 'div', role: 'tab' }), page)).toMatchObject({
      kind: 'ask',
      what: 'an element the page runs a script for',
    })
  })

  it('lets the submit button of a GET search form go without asking', () => {
    const form = { method: 'get', action: 'https://shop.test/search' }
    expect(
      classifyClick(info({ tag: 'button', inForm: true, form, searchForm: true }), page),
    ).toEqual({ kind: 'search', scope: { method: 'GET', host: 'shop.test' } })
    expect(searchScope(info({ form, searchForm: true }))).toEqual({
      method: 'GET',
      host: 'shop.test',
    })
    expect(searchScope(info({ form: { ...form, method: 'post' }, searchForm: true }))).toBe(
      undefined,
    )
    expect(
      searchScope(info({ form: { method: 'get', action: 'nonsense' }, searchForm: true })),
    ).toBe(undefined)
  })
})

/** Run one of the in-page functions in a sandbox, with `this` as the element. */
const compile = (source: string, sandbox: object = {}) =>
  runInNewContext(`(${source})`, { URL, ...sandbox }) as (
    this: unknown,
    ...args: unknown[]
  ) => unknown

interface FakeNode {
  tagName: string
  attrs?: Record<string, string>
  [key: string]: unknown
}

function element(node: FakeNode): Record<string, unknown> {
  return {
    disabled: false,
    isContentEditable: false,
    closest: () => null,
    ...node,
    getAttribute: (name: string) => node.attrs?.[name] ?? null,
  }
}

describe('the describe function, in a page', () => {
  const doc = { baseURI: 'https://shop.test/list' }

  it('describes a submit button in a POST form, with its resolved action', () => {
    const form = element({
      tagName: 'FORM',
      attrs: { method: 'POST', action: '/buy' },
      elements: [],
    })
    const button = element({
      tagName: 'BUTTON',
      attrs: { type: 'SUBMIT' },
      form,
      textContent: ' Buy now ',
    })
    expect(compile(DESCRIBE_FUNCTION, { document: doc }).call(button)).toMatchObject({
      tag: 'button',
      type: 'submit',
      inForm: true,
      form: { method: 'post', action: 'https://shop.test/buy' },
      searchForm: false,
      label: 'Buy now',
    })
  })

  it('finds a search field: the only text input of a GET form, or type=search', () => {
    const query = element({ tagName: 'INPUT', attrs: { type: 'text', name: 'q' } })
    const form = element({ tagName: 'FORM', attrs: {}, elements: [query] })
    query.form = form
    const described = compile(DESCRIBE_FUNCTION, { document: doc }).call(query) as ElementInfo
    expect(described).toMatchObject({ searchField: true, searchForm: true, name: 'q' })
    expect(described.form).toEqual({ method: 'get', action: 'https://shop.test/list' })

    const loose = element({ tagName: 'INPUT', attrs: { type: 'search', 'aria-label': 'Find' } })
    expect(compile(DESCRIBE_FUNCTION, { document: doc }).call(loose)).toMatchObject({
      searchField: true,
      form: null,
      ariaLabel: 'Find',
      label: 'Find',
    })
  })

  it('does not call a field in a login form a search field', () => {
    const user = element({ tagName: 'INPUT', attrs: { type: 'email', id: 'user' } })
    const pass = element({ tagName: 'INPUT', attrs: { type: 'password' } })
    const form = element({ tagName: 'FORM', attrs: { method: 'post' }, elements: [user, pass] })
    user.form = form
    user.labels = [{ textContent: ' Email ' }]
    expect(compile(DESCRIBE_FUNCTION, { document: doc }).call(user)).toMatchObject({
      searchField: false,
      searchForm: false,
      label: 'Email',
      id: 'user',
    })
  })

  it('resolves the link around an element', () => {
    const link = element({ tagName: 'A', attrs: { href: '/item', 'data-method': 'DELETE' } })
    link.href = 'https://shop.test/item'
    const span = element({ tagName: 'SPAN', closest: (sel: string) => (sel === 'a' ? link : null) })
    expect(compile(DESCRIBE_FUNCTION, { document: doc }).call(span)).toMatchObject({
      href: '/item',
      linkUrl: 'https://shop.test/item',
      dataMethod: 'delete',
    })
  })
})

describe('the active-element check, in a page', () => {
  it('follows focus into shadow roots and reports whether it is the element', () => {
    const inner = element({ tagName: 'INPUT', attrs: { type: 'password' } })
    const host = element({ tagName: 'DIV', shadowRoot: { activeElement: inner } })
    const run = compile(ACTIVE_FUNCTION, {
      document: { activeElement: host, baseURI: 'https://a.test/' },
    })
    expect(run.call(inner)).toMatchObject({ same: true, info: { tag: 'input', type: 'password' } })
    expect(run.call(host)).toMatchObject({ same: false })
    const none = compile(ACTIVE_FUNCTION, { document: { activeElement: null, baseURI: '' } })
    expect(none.call(inner)).toEqual({ same: false, info: null })
  })
})

describe('the select function, in a page', () => {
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
