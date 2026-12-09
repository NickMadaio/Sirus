import type { ComponentChild } from 'preact'
import { parseMarkdown, type Block, type Inline } from './markdown-parse.js'

/** How a viewer follows `[[links]]`: which note a target names, and what opening it does. */
export interface WikiLinks {
  readonly resolve: (target: string) => string | null
  readonly open: (path: string) => void
}

function renderWikilink(
  node: Extract<Inline, { type: 'wikilink' }>,
  index: number,
  links: WikiLinks | undefined,
): ComponentChild {
  const path = links?.resolve(node.target) ?? null
  if (links === undefined || path === null) {
    return (
      <span key={index} class="wikilink wikilink-missing">
        {node.label}
      </span>
    )
  }
  return (
    <button
      key={index}
      type="button"
      class="wikilink"
      title={path}
      onClick={() => {
        links.open(path)
      }}
    >
      {node.label}
    </button>
  )
}

function renderInline(nodes: readonly Inline[], links?: WikiLinks): ComponentChild[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case 'text':
        return node.text
      case 'code':
        return <code key={index}>{node.text}</code>
      case 'strong':
        return <strong key={index}>{renderInline(node.children, links)}</strong>
      case 'em':
        return <em key={index}>{renderInline(node.children, links)}</em>
      case 'cite':
        return (
          <sup key={index} class="cite">
            {node.n}
          </sup>
        )
      case 'wikilink':
        return renderWikilink(node, index, links)
      case 'link':
        return (
          <a key={index} href={node.href} target="_blank" rel="noopener noreferrer">
            {renderInline(node.children, links)}
          </a>
        )
    }
  })
}

function renderBlock(block: Block, index: number, links?: WikiLinks): ComponentChild {
  switch (block.type) {
    case 'heading': {
      const Tag = (['h3', 'h3', 'h4', 'h5'] as const)[block.level - 1] ?? 'h4'
      return <Tag key={index}>{renderInline(block.children, links)}</Tag>
    }
    case 'paragraph':
      return <p key={index}>{renderInline(block.children, links)}</p>
    case 'quote':
      return <blockquote key={index}>{renderInline(block.children, links)}</blockquote>
    case 'rule':
      return <hr key={index} />
    case 'code':
      return (
        <pre key={index} data-lang={block.lang === '' ? undefined : block.lang}>
          <code>{block.text}</code>
        </pre>
      )
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul'
      return (
        <Tag key={index}>
          {block.items.map((item, i) => (
            <li key={i}>{renderInline(item, links)}</li>
          ))}
        </Tag>
      )
    }
  }
}

/** Renders untrusted Markdown without ever touching innerHTML. */
export function Markdown({
  source,
  links,
}: {
  readonly source: string
  readonly links?: WikiLinks
}) {
  return (
    <div class="md">{parseMarkdown(source).map((block, i) => renderBlock(block, i, links))}</div>
  )
}
