import { Readability } from '@mozilla/readability'
import { parseHTML } from 'linkedom'
import { htmlToMarkdown } from './markdown.js'

export interface Extracted {
  readonly title: string | undefined
  readonly byline: string | undefined
  readonly publishedAt: string | undefined
  readonly canonicalUrl: string | undefined
  readonly markdown: string
  /** Length of the readable text that was kept. */
  readonly textLength: number
  /** Signals the verdict function reads. */
  readonly signals: PageSignals
}

export interface PageSignals {
  readonly scriptCount: number
  /** Lower-cased visible text (first 6,000 chars) plus the title, for marker matching. */
  readonly sample: string
  /** Lower-cased `<noscript>` text. */
  readonly noscript: string
  /** True when the body has an empty app mount point such as `#root` or `#__next`. */
  readonly hasAppRoot: boolean
}

/** The few DOM members used here; linkedom's own types lean on the DOM lib, which this package does not load. */
interface El {
  textContent: string | null
  innerHTML: string
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
  remove(): void
  querySelector(selector: string): El | null
  querySelectorAll(selector: string): ArrayLike<El>
  cloneNode(deep: boolean): El
}
interface Doc extends El {
  body: El | null
}

const PUBLISHED_SELECTORS = [
  'meta[property="article:published_time"]',
  'meta[name="article:published_time"]',
  'meta[itemprop="datePublished"]',
  'meta[name="date"]',
  'meta[name="pubdate"]',
  'meta[property="og:article:published_time"]',
]

function meta(document: Doc, selector: string): string | undefined {
  const value = document.querySelector(selector)?.getAttribute('content')?.trim()
  return value === undefined || value === '' ? undefined : value
}

function publishedAt(document: Doc): string | undefined {
  for (const selector of PUBLISHED_SELECTORS) {
    const value = meta(document, selector)
    if (value !== undefined) return value
  }
  const time = document.querySelector('time[datetime]')?.getAttribute('datetime')?.trim()
  return time === undefined || time === '' ? undefined : time
}

function absolutize(document: Doc, base: string): void {
  for (const [selector, attribute] of [
    ['a[href]', 'href'],
    ['img[src]', 'src'],
  ] as const) {
    for (const element of Array.from(document.querySelectorAll(selector))) {
      const value = element.getAttribute(attribute)
      if (value === null || /^(#|javascript:|mailto:|data:)/i.test(value)) continue
      try {
        element.setAttribute(attribute, new URL(value, base).toString())
      } catch {
        element.removeAttribute(attribute)
      }
    }
  }
}

function collectSignals(document: Doc, title: string | undefined): PageSignals {
  const noscript = Array.from(document.querySelectorAll('noscript')).map((n) => n.textContent ?? '')
  const scriptCount = document.querySelectorAll('script').length
  const hasAppRoot = ['#root', '#app', '#__next', '#__nuxt'].some(
    (selector) =>
      (document.querySelector(selector)?.textContent ?? '').trim() === '' &&
      document.querySelector(selector) !== null,
  )
  for (const element of Array.from(document.querySelectorAll('script,style,noscript'))) {
    element.remove()
  }
  const text = (document.body?.textContent ?? '').replace(/\s+/g, ' ').trim()
  return {
    scriptCount,
    sample: `${title ?? ''} ${text.slice(0, 6000)}`.toLowerCase(),
    noscript: noscript.join(' ').replace(/\s+/g, ' ').toLowerCase(),
    hasAppRoot,
  }
}

/** Readability over a linkedom document, then Markdown. Never throws on odd HTML. */
export function extractPage(html: string, pageUrl: string): Extracted {
  const document = (parseHTML as unknown as (html: string) => { document: Doc })(
    withRoot(html),
  ).document
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href')
  const published = publishedAt(document)
  const author =
    meta(document, 'meta[name="author"]') ?? meta(document, 'meta[property="article:author"]')
  absolutize(document, pageUrl)
  const titleText = document.querySelector('title')?.textContent?.trim()
  const signals = collectSignals(document.cloneNode(true) as Doc, titleText)
  const article = safeParse(document)
  const content = nonEmpty(article?.content) ?? document.body?.innerHTML ?? ''
  const markdown = htmlToMarkdown(content)
  const title = nonEmpty(article?.title) ?? nonEmpty(titleText)
  return {
    title,
    byline: nonEmpty(article?.byline) ?? author,
    publishedAt: published,
    canonicalUrl:
      canonical === null || canonical === undefined ? undefined : resolve(canonical, pageUrl),
    markdown,
    textLength: markdown.replace(/[#*>`|\-\s]/g, '').length,
    signals,
  }
}

interface Article {
  title?: string | null
  byline?: string | null
  content?: string | null
}

/** Readability's own types need the DOM lib, so the constructor is described here. */
const ReadabilityClass = Readability as unknown as new (doc: Doc) => { parse(): Article | null }

function safeParse(document: Doc): Article | null {
  try {
    return new ReadabilityClass(document).parse()
  } catch {
    return null
  }
}

function resolve(href: string, base: string): string | undefined {
  try {
    return new URL(href, base).toString()
  } catch {
    return undefined
  }
}

function nonEmpty(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === '' ? undefined : trimmed
}

/** linkedom needs an `<html>` element; fragments and empty strings get one. */
function withRoot(html: string): string {
  return /<html[\s>]/i.test(html) ? html : `<html><body>${html}</body></html>`
}
