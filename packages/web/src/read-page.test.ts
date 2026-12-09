import { describe, expect, it } from 'vitest'
import { classifyPage, verdictNote } from './classify.js'
import { extractPage } from './extract.js'
import { fetchPage, sniffKind, type FetchResult } from './fetch-page.js'
import { readPage } from './read-page.js'
import {
  ARTICLE_HTML,
  CLOUDFLARE_HTML,
  FORBIDDEN_HTML,
  JS_SHELL_HTML,
  PAYWALL_HTML,
  PLAIN_TEXT,
} from './__fixtures__/pages.js'
import { fakeFetch } from './__fixtures__/fake-fetch.js'

const URL_A = 'https://docs.test/docs/caching'
const read = (route: Parameters<typeof fakeFetch>[0][string], extra = {}) =>
  readPage(URL_A, { fetch: fakeFetch({ [URL_A]: route }).fetch, ...extra })

describe('extractPage', () => {
  const extracted = extractPage(ARTICLE_HTML, URL_A)

  it('keeps headings, links, code and tables as Markdown and drops chrome', () => {
    const md = extracted.markdown
    expect(md).toContain('## Cache-Control')
    expect(md).toContain('[ETag guide](https://docs.test/docs/etag)')
    expect(md).toContain('```')
    expect(md).toContain('Cache-Control: max-age=3600, must-revalidate')
    expect(md).toContain('| Directive | Meaning |')
    expect(md).toContain('| no-store | Never keep a copy |')
    expect(md).not.toContain('Buy our product')
    expect(md).not.toContain('analytics')
  })

  it('finds title, byline, date and canonical URL', () => {
    expect(extracted.title).toContain('Caching Headers Explained')
    expect(extracted.byline).toBe('Ada Example')
    expect(extracted.publishedAt).toBe('2026-03-04T10:00:00Z')
    expect(extracted.canonicalUrl).toBe('https://docs.test/docs/caching')
  })

  it('survives garbage HTML and takes the date from a time element', () => {
    const odd = extractPage('<time datetime="2026-01-02">x</time><p>hi', URL_A)
    expect(odd.publishedAt).toBe('2026-01-02')
    expect(extractPage('', URL_A).markdown).toBe('')
  })
})

describe('sniffKind and fetchPage', () => {
  it('sniffs by content type, then by the first bytes', () => {
    expect(sniffKind('application/pdf', '')).toBe('pdf')
    expect(sniffKind('', '%PDF-1.7')).toBe('pdf')
    expect(sniffKind('text/html', '')).toBe('html')
    expect(sniffKind('', '  <!DOCTYPE html>')).toBe('html')
    expect(sniffKind('text/plain', '')).toBe('text')
    expect(sniffKind('image/png', '')).toBe('other')
  })

  it('sends a browser-like UA and decodes the body', async () => {
    let init: RequestInit | undefined
    const fetch = (_u: string, i?: RequestInit) => {
      init = i
      return Promise.resolve(
        new Response('<p>hi</p>', { headers: { 'content-type': 'text/html; charset=utf-8' } }),
      )
    }
    const result = await fetchPage(URL_A, { fetch })
    expect(result).toMatchObject({
      kind: 'html',
      body: '<p>hi</p>',
      contentType: 'text/html',
      truncated: false,
    })
    expect(JSON.stringify(init?.headers)).toContain('Mozilla/5.0')
  })

  it('caps the body size and reports truncation', async () => {
    const { fetch } = fakeFetch({ [URL_A]: { body: 'x'.repeat(5000), contentType: 'text/plain' } })
    const result = await fetchPage(URL_A, { fetch, maxBytes: 1000 })
    expect(result.body).toHaveLength(1000)
    expect(result.truncated).toBe(true)
  })

  it('does not download PDFs and survives an unknown charset', async () => {
    const pdf = await fetchPage(URL_A, {
      fetch: fakeFetch({ [URL_A]: { body: '%PDF-1.4 ...', contentType: 'application/pdf' } }).fetch,
    })
    expect(pdf).toMatchObject({ kind: 'pdf', body: '' })
    const odd = await fetchPage(URL_A, {
      fetch: fakeFetch({ [URL_A]: { body: 'ok', contentType: 'text/plain; charset=nope-9' } })
        .fetch,
    })
    expect(odd.body).toBe('ok')
  })

  it('turns network failures, timeouts and cancels into SirusErrors', async () => {
    const down = fakeFetch({ [URL_A]: new Error('ECONNRESET') }).fetch
    await expect(fetchPage(URL_A, { fetch: down })).rejects.toMatchObject({ code: 'tool_failed' })
    const hang = (_u: string, init?: RequestInit) =>
      new Promise<Response>((_res, rej) =>
        init?.signal?.addEventListener('abort', () => {
          rej(new Error('abort'))
        }),
      )
    await expect(fetchPage(URL_A, { fetch: hang, timeoutMs: 10 })).rejects.toMatchObject({
      code: 'timeout',
    })
    const controller = new AbortController()
    const pending = fetchPage(URL_A, { fetch: hang, signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' })
  })
})

describe('verdicts', () => {
  it('ok for a real article', async () => {
    const page = await read({ body: ARTICLE_HTML })
    expect(page).toMatchObject({ verdict: 'ok', note: '', layer: 'fetch', escalations: 0 })
    expect(page.markdown).toContain('Cache-Control')
  })

  it('js_shell for a script-only page', async () => {
    const page = await read({ body: JS_SHELL_HTML })
    expect(page.verdict).toBe('js_shell')
    expect(page.markdown).toBe('')
    expect(page.note).toMatch(/JavaScript/)
  })

  it('paywall, challenge, blocked, pdf, not_html, empty and text', async () => {
    expect((await read({ body: PAYWALL_HTML })).verdict).toBe('paywall')
    expect((await read({ body: CLOUDFLARE_HTML, status: 503 })).verdict).toBe('challenge')
    expect((await read({ body: CLOUDFLARE_HTML })).verdict).toBe('challenge')
    expect((await read({ body: FORBIDDEN_HTML, status: 403 })).verdict).toBe('blocked')
    expect((await read({ status: 429, body: 'slow down' })).verdict).toBe('blocked')
    expect((await read({ body: '%PDF-1.4', contentType: 'application/pdf' })).verdict).toBe('pdf')
    expect((await read({ body: 'x', contentType: 'image/png' })).verdict).toBe('not_html')
    expect((await read({ status: 404, body: '<p>nope</p>' })).verdict).toBe('empty')
    expect((await read({ body: '<html><body></body></html>' })).verdict).toBe('empty')
    const text = await read({ body: PLAIN_TEXT, contentType: 'text/plain' })
    expect(text).toMatchObject({ verdict: 'ok' })
    expect(text.markdown).toContain('Plain text document')
    expect((await read({ body: 'tiny', contentType: 'text/plain' })).verdict).toBe('empty')
  })

  it('a long article that mentions subscribing is still ok', async () => {
    const more = '<p>Subscribers only newsletter. '.concat(
      'Long text about caching. '.repeat(200),
      '</p></article>',
    )
    const body = ARTICLE_HTML.replace('</article>', more)
    expect((await read({ body })).verdict).toBe('ok')
  })

  it('classifies without extraction and annotates HTTP status in notes', () => {
    const fetched: FetchResult = {
      url: URL_A,
      finalUrl: URL_A,
      status: 200,
      contentType: 'text/html',
      kind: 'html',
      body: '',
      truncated: false,
    }
    expect(classifyPage(fetched)).toBe('empty')
    expect(verdictNote('blocked', 403)).toContain('HTTP 403')
    expect(verdictNote('ok', 200)).toBe('')
  })

  it('caps the Markdown at maxChars', async () => {
    const page = await read({ body: ARTICLE_HTML }, { maxChars: 300 })
    expect(page.markdown.length).toBeLessThanOrEqual(300)
  })
})

describe('escalation hook', () => {
  it('re-reads rendered HTML for a JS shell', async () => {
    const calls: string[] = []
    const escalate = (url: string) => {
      calls.push(url)
      return Promise.resolve(ARTICLE_HTML)
    }
    const page = await read({ body: JS_SHELL_HTML }, { escalate })
    expect(page).toMatchObject({ verdict: 'ok', layer: 'render', escalations: 1 })
    expect(calls).toEqual([URL_A])
  })

  it('does not escalate for challenges, when out of budget, or when the hook fails', async () => {
    const escalate = () => Promise.resolve(ARTICLE_HTML)
    expect((await read({ body: CLOUDFLARE_HTML }, { escalate })).layer).toBe('fetch')
    expect((await read({ body: JS_SHELL_HTML }, { escalate, escalationsLeft: 0 })).verdict).toBe(
      'js_shell',
    )
    const failing = () => Promise.reject(new Error('no browser'))
    expect((await read({ body: JS_SHELL_HTML }, { escalate: failing })).verdict).toBe('js_shell')
  })
})
