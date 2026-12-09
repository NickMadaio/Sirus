import TurndownService from 'turndown'

interface TableNode {
  querySelectorAll(selector: string): ArrayLike<{ textContent: string | null }>
}

function cellText(cell: { textContent: string | null }): string {
  return (cell.textContent ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()
}

/** A table as a GitHub-style Markdown table, using the first row as the header. */
function tableToMarkdown(node: unknown): string {
  const rows = Array.from((node as TableNode).querySelectorAll('tr')).map((row) =>
    Array.from((row as unknown as TableNode).querySelectorAll('th,td')).map(cellText),
  )
  const width = Math.max(0, ...rows.map((row) => row.length))
  const [head, ...body] = rows.filter((row) => row.length > 0)
  if (head === undefined || width === 0) return ''
  const pad = (row: readonly string[]): string =>
    `| ${[...row, ...Array<string>(width - row.length).fill('')].join(' | ')} |`
  const divider = `| ${Array<string>(width).fill('---').join(' | ')} |`
  return `\n\n${[pad(head), divider, ...body.map(pad)].join('\n')}\n\n`
}

function createService(): TurndownService {
  const service = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '*',
  })
  service.remove(['script', 'style', 'noscript', 'nav', 'aside', 'footer', 'form', 'iframe'])
  service.addRule('table', {
    filter: 'table',
    replacement: (_content, node) => tableToMarkdown(node),
  })
  return service
}

const service = createService()

/** HTML to Markdown: headings, links, lists, fenced code and tables are kept; scripts, nav and ads are dropped. */
export function htmlToMarkdown(html: string): string {
  return service
    .turndown(html)
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
