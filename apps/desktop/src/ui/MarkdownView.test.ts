// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Markdown } from './MarkdownView.js'

afterEach(cleanup)

const draw = (source: string): HTMLElement =>
  render(h(Markdown, { source })).container as HTMLElement

describe('Markdown view', () => {
  it('renders the supported syntax', () => {
    const root = draw(
      '# T\n\nhello **bold** and *it* `code` [1]\n\n- a\n- b\n\n1. c\n\n> q\n\n---\n\n```js\nlet x\n```\n\n## Two\n\n#### Four',
    )
    expect(root.querySelector('h3')?.textContent).toBe('T')
    expect(root.querySelector('strong')?.textContent).toBe('bold')
    expect(root.querySelector('em')?.textContent).toBe('it')
    expect(root.querySelector('p code')?.textContent).toBe('code')
    expect(root.querySelector('sup.cite')?.textContent).toBe('1')
    expect(root.querySelectorAll('ul li')).toHaveLength(2)
    expect(root.querySelector('ol li')?.textContent).toBe('c')
    expect(root.querySelector('blockquote')?.textContent).toBe('q')
    expect(root.querySelector('hr')).not.toBeNull()
    expect(root.querySelector('pre[data-lang="js"] code')?.textContent).toBe('let x')
    expect(root.querySelectorAll('h3,h4,h5')).toHaveLength(3)
  })

  it('escapes HTML instead of injecting it', () => {
    const root = draw(
      '<script>window.__pwned = 1</script>\n\n<img src=x onerror="window.__pwned = 1">',
    )
    expect(root.querySelector('script')).toBeNull()
    expect(root.querySelector('img')).toBeNull()
    expect(root.textContent).toContain('<script>window.__pwned = 1</script>')
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined()
  })

  it('escapes HTML inside code, emphasis and link text', () => {
    const root = draw('`<b>x</b>` **<i>y</i>** [<u>z</u>](https://example.org)')
    expect(root.querySelector('b, i, u')).toBeNull()
    expect(root.textContent).toContain('<b>x</b>')
    expect(root.textContent).toContain('<i>y</i>')
    expect(root.querySelector('a')?.textContent).toBe('<u>z</u>')
  })

  it('drops dangerous link targets and hardens good ones', () => {
    const root = draw(
      '[bad](javascript:alert(1)) [data](data:text/html;base64,AAAA) [ok](https://example.org)',
    )
    const links = [...root.querySelectorAll('a')]
    expect(links).toHaveLength(1)
    expect(links[0]?.getAttribute('href')).toBe('https://example.org')
    expect(links[0]?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(links[0]?.getAttribute('target')).toBe('_blank')
    expect(root.textContent).toContain('bad')
  })

  it('cannot break out of attributes through a URL', () => {
    const root = draw('[x](https://example.org/"onmouseover="alert(1))')
    const anchor = root.querySelector('a')
    expect(anchor?.getAttributeNames().sort()).toEqual(['href', 'rel', 'target'])
  })
})

describe('Markdown view wikilinks', () => {
  const links = { resolve: (target: string) => (target === 'Beta' ? 'Inbox/Beta.md' : null) }

  it('opens a resolved link and shows a missing one as plain text', () => {
    const open = vi.fn()
    const root = render(
      h(Markdown, { source: 'to [[Beta]] and [[Nope]]', links: { ...links, open } }),
    ).container as HTMLElement
    const buttons = root.querySelectorAll<HTMLButtonElement>('button.wikilink')
    expect(buttons).toHaveLength(1)
    buttons[0]?.click()
    expect(open).toHaveBeenCalledWith('Inbox/Beta.md')
    expect(root.querySelector('span.wikilink-missing')?.textContent).toBe('Nope')
  })

  it('shows a wikilink as plain text when no resolver is given', () => {
    const root = draw('see [[Beta]]')
    expect(root.querySelector('button')).toBeNull()
    expect(root.textContent).toContain('Beta')
  })

  it('never turns note text into elements', () => {
    const root = render(
      h(Markdown, {
        source: '<img src=x onerror=alert(1)> [[<b>x</b>]]',
        links: { ...links, open: vi.fn() },
      }),
    ).container as HTMLElement
    expect(root.querySelector('img')).toBeNull()
    expect(root.querySelector('b')).toBeNull()
  })
})
