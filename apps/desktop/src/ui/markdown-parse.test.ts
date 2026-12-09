import { describe, expect, it } from 'vitest'
import { parseInline, parseMarkdown, safeHref } from './markdown-parse.js'

describe('safeHref', () => {
  it.each(['https://example.org/a?b=1', 'http://example.org', 'mailto:a@b.co'])(
    'allows %s',
    (url) => {
      expect(safeHref(url)).toBe(url)
    },
  )

  it.each([
    'javascript:alert(1)',
    ' JaVaScRiPt:alert(1)',
    'data:text/html,<script>1</script>',
    'vbscript:x',
    'file:///etc/passwd',
    '//example.org',
    '/relative',
    'not a url',
    '',
  ])('rejects %j', (url) => {
    expect(safeHref(url)).toBeNull()
  })
})

describe('parseInline', () => {
  it('parses code, bold, italic and citations', () => {
    expect(parseInline('a `b` **c** *d* _e_ __f__ [2]')).toEqual([
      { type: 'text', text: 'a ' },
      { type: 'code', text: 'b' },
      { type: 'text', text: ' ' },
      { type: 'strong', children: [{ type: 'text', text: 'c' }] },
      { type: 'text', text: ' ' },
      { type: 'em', children: [{ type: 'text', text: 'd' }] },
      { type: 'text', text: ' ' },
      { type: 'em', children: [{ type: 'text', text: 'e' }] },
      { type: 'text', text: ' ' },
      { type: 'strong', children: [{ type: 'text', text: 'f' }] },
      { type: 'text', text: ' ' },
      { type: 'cite', n: 2 },
    ])
  })

  it('leaves snake_case words alone', () => {
    expect(parseInline('use my_var_name here')).toEqual([
      { type: 'text', text: 'use my_var_name here' },
    ])
  })

  it('keeps markup inside code spans literal', () => {
    expect(parseInline('`**x**`')).toEqual([{ type: 'code', text: '**x**' }])
  })

  it('nests emphasis in bold, to a bounded depth', () => {
    const [bold] = parseInline('**a *b* c**')
    expect(bold).toMatchObject({ type: 'strong' })
    const deep = parseInline('**a **b **c **d **e** f** g** h**')
    expect(JSON.stringify(deep)).toContain('"type"')
  })

  it('links only safe URLs, otherwise keeps the text', () => {
    expect(parseInline('[hi](https://example.org)')).toEqual([
      { type: 'link', href: 'https://example.org', children: [{ type: 'text', text: 'hi' }] },
    ])
    const parts = parseInline('[click](javascript:alert(1))')
    expect(parts.some((part) => part.type === 'link')).toBe(false)
    expect(parts[0]).toEqual({ type: 'text', text: 'click' })
  })
})

describe('parseMarkdown', () => {
  it('parses headings, paragraphs, lists, quotes, rules and fences', () => {
    const blocks = parseMarkdown(
      [
        '# One',
        '',
        'para line',
        'continues',
        '',
        '- a',
        '- b',
        '',
        '1. x',
        '2) y',
        '',
        '> quote',
        '---',
        '```ts',
        'const a = 1',
        '',
        'b',
        '```',
      ].join('\n'),
    )
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'list',
      'list',
      'quote',
      'rule',
      'code',
    ])
    expect(blocks[1]).toMatchObject({ children: [{ type: 'text', text: 'para line continues' }] })
    expect(blocks[2]).toMatchObject({ ordered: false })
    expect(blocks[3]).toMatchObject({ ordered: true })
    expect(blocks[6]).toEqual({ type: 'code', lang: 'ts', text: 'const a = 1\n\nb' })
  })

  it('clamps deep headings and handles CRLF', () => {
    expect(parseMarkdown('###### six\r\nnext')[0]).toMatchObject({ type: 'heading', level: 4 })
  })

  it('does not run away on an unterminated fence', () => {
    expect(parseMarkdown('```\nopen')).toEqual([{ type: 'code', lang: '', text: 'open' }])
  })

  it('ends a paragraph where another block starts', () => {
    expect(parseMarkdown('text\n- item').map((b) => b.type)).toEqual(['paragraph', 'list'])
  })

  it('returns nothing for blank input', () => {
    expect(parseMarkdown('  \n\n')).toEqual([])
  })
})

describe('wikilinks', () => {
  it('parses [[Note]], aliases and headings, ahead of citations', () => {
    expect(parseInline('see [[Beta]], [[Folder/Gamma#Part|the gamma]] and [[1]]')).toEqual([
      { type: 'text', text: 'see ' },
      { type: 'wikilink', target: 'Beta', label: 'Beta' },
      { type: 'text', text: ', ' },
      { type: 'wikilink', target: 'Folder/Gamma#Part', label: 'the gamma' },
      { type: 'text', text: ' and ' },
      { type: 'wikilink', target: '1', label: '1' },
    ])
  })

  it('leaves an unclosed [[ as text', () => {
    expect(parseInline('a [[b')).toEqual([{ type: 'text', text: 'a [[b' }])
  })
})
