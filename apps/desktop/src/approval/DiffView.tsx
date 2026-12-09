import { parseDiff, type DiffKind } from './diff-lines.js'

const MARK: Readonly<Record<DiffKind, string>> = { add: '+', del: '-', ctx: ' ', gap: '⋯', cut: '' }

/** A quiet diff: added and removed lines tinted, nothing else loud. Text only, never HTML. */
export function DiffView({ diff }: { readonly diff: string }) {
  const { title, lines } = parseDiff(diff)
  return (
    <div
      class="ask-diff"
      role="group"
      aria-label={title === '' ? 'Change preview' : `Changes to ${title}`}
    >
      {title !== '' && <div class="ask-diff-title">{title}</div>}
      <pre tabIndex={0}>
        {lines.map((line, index) => (
          <div key={index} class={`diff-line diff-${line.kind}`}>
            <span class="diff-mark" aria-hidden="true">
              {MARK[line.kind]}
            </span>
            <span class="diff-text">{line.text}</span>
          </div>
        ))}
      </pre>
    </div>
  )
}
