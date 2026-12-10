import { useState } from 'preact/hooks'
import type { Artifact } from '@sirus/contracts'
import type { SubtaskView, TimelineItem } from '../state/turn-view.js'
import { BranchIcon, ChevronIcon, FileIcon } from '../ui/icons.js'
import { ToolCard } from './ToolCard.js'

function lineClass(line: string): string {
  if (line.startsWith('+') && !line.startsWith('+++')) return 'diff-add'
  if (line.startsWith('-') && !line.startsWith('---')) return 'diff-del'
  return line.startsWith('@@') ? 'diff-hunk' : ''
}

function ArtifactCard({ artifact }: { readonly artifact: Artifact }) {
  const [open, setOpen] = useState(artifact.kind === 'diff')
  const body = artifact.content
  return (
    <div class="artifact">
      <button
        type="button"
        class="tool-head"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v)
        }}
        disabled={body === undefined}
      >
        <span class="tool-icon">
          <FileIcon size={14} />
        </span>
        <span class="tool-name">{artifact.kind}</span>
        <span class="tool-line">{artifact.title}</span>
        {body !== undefined && <ChevronIcon class={open ? 'chev chev-open' : 'chev'} size={12} />}
      </button>
      {open && body !== undefined && (
        <pre class="diff">
          {body.split('\n').map((line, index) => (
            <span key={index} class={`diff-line ${lineClass(line)}`}>
              {line}
              {'\n'}
            </span>
          ))}
        </pre>
      )}
    </div>
  )
}

function Subtask({ task }: { readonly task: SubtaskView }) {
  return (
    <div class={`subtask subtask-${task.state}`}>
      <BranchIcon size={14} />
      <div>
        <span class="subtask-title">{task.title}</span>
        <small>{task.summary ?? `Working with ${task.model}`}</small>
      </div>
    </div>
  )
}

function Item({ item }: { readonly item: TimelineItem }) {
  switch (item.kind) {
    case 'tool':
      return <ToolCard card={item} />
    case 'note':
      return <p class={item.routing === true ? 'note note-route' : 'note'}>{item.text}</p>
    case 'subtask':
      return <Subtask task={item} />
    case 'artifact':
      return <ArtifactCard artifact={item.artifact} />
  }
}

function keyOf(item: TimelineItem, index: number): string {
  switch (item.kind) {
    case 'tool':
      return item.callId
    case 'subtask':
      return item.subtaskId
    case 'artifact':
      return item.artifact.id
    case 'note':
      return `note-${String(item.seq)}-${String(index)}`
  }
}

export function Timeline({ items }: { readonly items: readonly TimelineItem[] }) {
  if (items.length === 0) return null
  return (
    <div class="timeline" aria-live="polite" aria-relevant="additions">
      {items.map((item, index) => (
        <Item key={keyOf(item, index)} item={item} />
      ))}
    </div>
  )
}
