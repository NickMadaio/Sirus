import type { ComponentChild } from 'preact'
import { parseMarkdown, type Block, type Inline } from './markdown-parse.js'

function renderInline(nodes: readonly Inline[]): ComponentChild[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case 'text':
        return node.text
      case 'code':
        return <code key={index}>{node.text}</code>
      case 'strong':
        return <strong key={index}>{renderInline(node.children)}</strong>
      case 'em':
        return <em key={index}>{renderInline(node.children)}</em>
      case 'cite':
        return (
          <sup key={index} class="cite">
            {node.n}
          </sup>
        )
      case 'link':
        return (
          <a key={index} href={node.href} target="_blank" rel="noopener noreferrer">
            {renderInline(node.children)}
          </a>
        )
    }
  })
}

function renderBlock(block: Block, index: number): ComponentChild {
  switch (block.type) {
    case 'heading': {
      const Tag = (['h3', 'h3', 'h4', 'h5'] as const)[block.level - 1] ?? 'h4'
      return <Tag key={index}>{renderInline(block.children)}</Tag>
    }
    case 'paragraph':
      return <p key={index}>{renderInline(block.children)}</p>
    case 'quote':
      return <blockquote key={index}>{renderInline(block.children)}</blockquote>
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
            <li key={i}>{renderInline(item)}</li>
          ))}
        </Tag>
      )
    }
  }
}

/** Renders untrusted Markdown without ever touching innerHTML. */
export function Markdown({ source }: { readonly source: string }) {
  return <div class="md">{parseMarkdown(source).map(renderBlock)}</div>
}
