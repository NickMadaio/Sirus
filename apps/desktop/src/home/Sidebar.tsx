import type { ProjectSummary, SessionSummary } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { chipFor, relativeTime } from '../state/selectors.js'
import { BellIcon, BookIcon, ChevronIcon, FolderIcon, GearIcon, PlusIcon } from '../ui/icons.js'
import { StatusChip } from '../ui/StatusChip.js'
import { dropTarget } from './drag.js'

export type SidebarView = 'projects' | 'needs'

interface Props {
  readonly projects: readonly ProjectSummary[]
  readonly sessions: readonly SessionSummary[]
  readonly needs: readonly SessionSummary[]
  readonly selectedId: string | null
  readonly view: SidebarView
  readonly now: number
  readonly onView: (view: SidebarView) => void
  readonly onSelect: (id: string) => void
  readonly onNew: (projectId?: string) => void
  readonly onMove: (sessionId: string, projectId: string) => void
  readonly onSettings: () => void
  /** The Brain view is showing instead of a chat. */
  readonly brainOpen: boolean
  readonly onBrain: () => void
}

function Row({
  session,
  selected,
  now,
  onSelect,
}: {
  readonly session: SessionSummary
  readonly selected: boolean
  readonly now: number
  readonly onSelect: () => void
}) {
  const chip = chipFor(session.state)
  return (
    <li>
      <button
        type="button"
        class={selected ? 'row row-on' : 'row'}
        draggable
        aria-current={selected ? 'true' : undefined}
        onDragStart={(event) => {
          event.dataTransfer?.setData('text/plain', session.id)
          if (event.dataTransfer !== null) event.dataTransfer.effectAllowed = 'move'
        }}
        onClick={onSelect}
      >
        <span class="row-top">
          <span class="row-title">{session.title}</span>
          <time class="row-time">{relativeTime(session.updatedAt, now)}</time>
        </span>
        <span class="row-bottom">
          <span class="row-note">{session.lastNote ?? ''}</span>
          {chip !== null && <StatusChip chip={chip} />}
        </span>
      </button>
    </li>
  )
}

function Group({
  project,
  children,
  collapsed,
  over,
  onToggle,
  onNew,
  onOver,
  onDrop,
}: {
  readonly project: ProjectSummary
  readonly children: preact.ComponentChildren
  readonly collapsed: boolean
  readonly over: boolean
  readonly onToggle: () => void
  readonly onNew: () => void
  readonly onOver: (over: boolean) => void
  readonly onDrop: (sessionId: string) => void
}) {
  return (
    <section
      class={over ? 'group group-over' : 'group'}
      onDragOver={(event) => {
        event.preventDefault()
        onOver(true)
      }}
      onDragLeave={() => {
        onOver(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        onOver(false)
        const id = event.dataTransfer?.getData('text/plain')
        if (id !== undefined && id !== '') onDrop(id)
      }}
    >
      <div class="group-head">
        <button type="button" class="group-toggle" aria-expanded={!collapsed} onClick={onToggle}>
          <ChevronIcon size={11} class={collapsed ? 'chev' : 'chev chev-open'} />
          <FolderIcon size={13} />
          <span>{project.name}</span>
          <span class="group-count">{project.sessionCount}</span>
        </button>
        <button
          type="button"
          class="icon-btn"
          aria-label={`New chat in ${project.name}`}
          onClick={onNew}
        >
          <PlusIcon size={13} />
        </button>
      </div>
      {!collapsed && <ul class="rows">{children}</ul>}
    </section>
  )
}

export function Sidebar(props: Props) {
  const [collapsed, setCollapsed] = useState<readonly string[]>([])
  const [over, setOver] = useState<string | null>(null)
  const toggle = (id: string): void => {
    setCollapsed((current) =>
      current.includes(id) ? current.filter((c) => c !== id) : [...current, id],
    )
  }
  const row = (session: SessionSummary) => (
    <Row
      key={session.id}
      session={session}
      selected={session.id === props.selectedId}
      now={props.now}
      onSelect={() => {
        props.onSelect(session.id)
      }}
    />
  )

  return (
    <aside class="sidebar" aria-label="Chats">
      <div class="brand">
        <span class="orb-ring">
          <span class="orb-dot" />
        </span>
        <span class="wordmark">SIRUS</span>
        <button type="button" class="icon-btn" aria-label="Settings" onClick={props.onSettings}>
          <GearIcon size={15} />
        </button>
      </div>
      <button
        type="button"
        class="new-chat"
        onClick={() => {
          props.onNew()
        }}
      >
        <PlusIcon size={14} /> New chat
      </button>
      <button
        type="button"
        class={props.view === 'needs' ? 'needs needs-on' : 'needs'}
        aria-pressed={props.view === 'needs'}
        onClick={() => {
          props.onView(props.view === 'needs' ? 'projects' : 'needs')
        }}
      >
        <BellIcon size={14} />
        <span>Needs you</span>
        {props.needs.length > 0 && <span class="badge">{props.needs.length}</span>}
      </button>
      <button
        type="button"
        class={props.brainOpen ? 'needs brain-on' : 'needs'}
        aria-pressed={props.brainOpen}
        onClick={props.onBrain}
      >
        <BookIcon size={14} />
        <span>Brain</span>
      </button>
      <div class="caption side-caption">
        {props.view === 'needs' ? 'Waiting on you' : 'Projects'}
      </div>
      <nav class="side-scroll">
        {props.view === 'needs' ? (
          props.needs.length === 0 ? (
            <p class="side-empty">Nothing is waiting on you.</p>
          ) : (
            <ul class="rows">{props.needs.map(row)}</ul>
          )
        ) : (
          props.projects.map((project) => (
            <Group
              key={project.id}
              project={project}
              collapsed={collapsed.includes(project.id)}
              over={over === project.id}
              onToggle={() => {
                toggle(project.id)
              }}
              onNew={() => {
                props.onNew(project.id)
              }}
              onOver={(isOver) => {
                setOver(isOver ? project.id : null)
              }}
              onDrop={(sessionId) => {
                const move = dropTarget(sessionId, props.sessions, project.id)
                if (move !== null) props.onMove(move.sessionId, move.projectId)
              }}
            >
              {props.sessions.filter((s) => s.projectId === project.id).map(row)}
            </Group>
          ))
        )}
      </nav>
    </aside>
  )
}
