import { describe, expect, it } from 'vitest'
import type { AxNode } from './cdp-schemas.js'
import { EMPTY_REFS, buildSnapshot, renderSnapshot } from './snapshot.js'

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value')
  return value
}

const node = (id: string, role: string, name: string, extra: Partial<AxNode> = {}): AxNode => ({
  nodeId: id,
  role: { value: role },
  name: { value: name },
  ...extra,
})

const TREE: readonly AxNode[] = [
  node('1', 'RootWebArea', 'Shop', { childIds: ['2', '3', '4', '8', '9'] }),
  node('2', 'heading', 'Welcome', {
    childIds: ['5'],
    properties: [{ name: 'level', value: { value: 1 } }],
    parentId: '1',
  }),
  node('5', 'StaticText', 'Welcome', { parentId: '2' }),
  node('3', 'link', 'Cart', { backendDOMNodeId: 30, childIds: ['6'], parentId: '1' }),
  node('6', 'StaticText', 'Cart', { parentId: '3' }),
  node('4', 'textbox', 'Search', {
    backendDOMNodeId: 40,
    value: { value: '  shoes ' },
    properties: [
      { name: 'required', value: { value: true } },
      { name: 'disabled', value: { value: false } },
      { name: 'checked', value: { value: 'mixed' } },
    ],
    parentId: '1',
  }),
  node('8', 'generic', '', { childIds: ['7'], parentId: '1' }),
  node('7', 'StaticText', 'Free   shipping\n over $50', { parentId: '8' }),
  node('9', 'image', 'Logo', { parentId: '1', ignored: false }),
  node('10', 'button', 'Hidden', { backendDOMNodeId: 99, ignored: true, parentId: '1' }),
]

describe('buildSnapshot', () => {
  it('lists headings, actions with stable refs, states and plain text once', () => {
    const { lines, refs } = buildSnapshot(TREE, EMPTY_REFS)
    expect(lines).toEqual([
      'heading "Welcome" (h1)',
      '[e1] link "Cart"',
      '[e2] textbox "Search" value="shoes" (checked=mixed, required)',
      'Free shipping over $50',
      'image "Logo"',
    ])
    expect(refs.byRef.get('e2')).toBe(40)
    expect(refs.next).toBe(3)
  })

  it('keeps the same name for the same element on the next snapshot, and numbers new ones on', () => {
    const first = buildSnapshot(TREE, EMPTY_REFS)
    const root = node('1', 'RootWebArea', 'Shop', { childIds: ['3', '11'] })
    const more = [
      root,
      must(TREE[3]),
      node('11', 'button', 'Buy', { backendDOMNodeId: 50, parentId: '1' }),
    ]
    const second = buildSnapshot(more, first.refs)
    expect(second.lines).toContain('[e1] link "Cart"')
    expect(second.lines).toContain('[e3] button "Buy"')
  })

  it('drops refs for elements that are gone', () => {
    const first = buildSnapshot(TREE, EMPTY_REFS)
    const second = buildSnapshot(TREE.slice(0, 2), first.refs)
    expect(second.refs.byRef.size).toBe(0)
  })

  it('shows an action that has no backing element without a ref, and clips long text', () => {
    const long = 'x'.repeat(500)
    const { lines } = buildSnapshot(
      [node('1', 'button', ''), node('2', 'StaticText', long, { parentId: '0' })],
      EMPTY_REFS,
    )
    expect(lines[0]).toBe('button')
    expect(lines[1]?.length).toBe(200)
  })

  it('handles an empty tree and indents no deeper than a cap', () => {
    expect(buildSnapshot([], EMPTY_REFS).lines).toEqual([])
    const deep = Array.from({ length: 14 }, (_, i) =>
      node(String(i), 'heading', `h${String(i)}`, {
        ...(i > 0 ? { parentId: String(i - 1) } : {}),
        childIds: [String(i + 1)],
      }),
    )
    const last = buildSnapshot(deep, EMPTY_REFS).lines.at(-1) ?? ''
    expect(last.length - last.trimStart().length).toBe(16)
  })
})

describe('renderSnapshot', () => {
  const lines = ['a', 'b', 'c', 'd']

  it('shows a header and every line the first time', () => {
    expect(renderSnapshot({ url: 'https://x.test/', title: 'X', lines })).toBe(
      'Page: X\nURL: https://x.test/\na\nb\nc\nd',
    )
    expect(renderSnapshot({ url: 'u', title: '', lines: [] })).toContain('nothing to show')
    expect(renderSnapshot({ url: 'u', title: '', lines })).toContain('(untitled)')
  })

  it('says so when nothing changed', () => {
    expect(renderSnapshot({ url: 'u', title: 't', lines, previous: lines })).toContain(
      'No changes since the last snapshot.',
    )
  })

  it('shows only the difference when it is small, and the whole page when it is big', () => {
    const small = renderSnapshot({
      url: 'u',
      title: 't',
      lines: ['a', 'b', 'c', 'e'],
      previous: lines,
    })
    expect(small).toContain('+ e')
    expect(small).toContain('- d')
    expect(small).not.toContain('\na\n')
    const big = renderSnapshot({
      url: 'u',
      title: 't',
      lines: ['x', 'y', 'z', 'w'],
      previous: lines,
    })
    expect(big).toContain('\nx\ny\nz\nw')
    expect(big).not.toContain('Changes since')
  })

  it('cuts a long page and says how much is left', () => {
    const many = Array.from({ length: 100 }, (_, i) => `line ${String(i)} ${'x'.repeat(50)}`)
    const text = renderSnapshot({ url: 'u', title: 't', lines: many, maxChars: 500 })
    expect(text.length).toBeLessThan(800)
    expect(text).toMatch(/\[\d+ more lines not shown\. Use browser_read/)
  })
})
