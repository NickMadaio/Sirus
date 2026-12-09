import type { ProjectSummary, SessionSummary } from '@sirus/app-api'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { chipFor, relativeTime, sessionRunning } from '../state/selectors.js'
import { BellIcon, BookIcon, GearIcon, PlusIcon } from '../ui/icons.js'
import { StatusChip } from '../ui/StatusChip.js'
import { ChatActionsView, POPOVER_SIZE } from './chat-actions-menu.js'
import { freshIds, useChatActions, waitForLeave } from './chat-actions.js'
import { dropTarget } from './drag.js'
import { ProjectAdd } from './project-add.js'
import { ProjectGroup, type ProjectManage } from './project-group.js'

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
  /** Delete a chat (`stop`: cancel its running turn first). Resolves true once it is gone. */
  readonly onDelete: (sessionId: string, stop: boolean) => Promise<boolean>
  /** Make, rename and remove projects. Without it the sidebar only lists them. */
  readonly manage?: ProjectManage
  readonly onSettings: (event: { readonly currentTarget: Element }) => void
  /** The Brain view is showing instead of a chat. */
  readonly brainOpen: boolean
  readonly onBrain: () => void
}

interface RowProps {
  readonly session: SessionSummary
  readonly selected: boolean
  readonly now: number
  /** The row was just added: it eases in. */
  readonly entering: boolean
  readonly onSelect: () => void
  readonly onEntered: () => void
  readonly onDelete: (stop: boolean) => Promise<boolean>
}

function rowClass(entering: boolean, leaving: boolean): string {
  return ['row-item', entering ? 'row-entering' : '', leaving ? 'row-leaving' : '']
    .filter((name) => name !== '')
    .join(' ')
}

function Row({ session, selected, now, entering, onSelect, onEntered, onDelete }: RowProps) {
  const chip = chipFor(session.state)
  const actions = useChatActions(POPOVER_SIZE)
  const [leaving, setLeaving] = useState(false)
  const running = sessionRunning(session.state)
  const remove = async (): Promise<boolean> => {
    setLeaving(true)
    await waitForLeave()
    // A refused delete brings the row back; the confirmation says why.
    const ok = await onDelete(running)
    if (!ok) setLeaving(false)
    return ok
  }
  return (
    <li
      class={rowClass(entering, leaving)}
      onContextMenu={(event) => {
        event.preventDefault()
        actions.openMenu()
      }}
      onAnimationEnd={(event) => {
        if (entering && event.target === event.currentTarget) onEntered()
      }}
    >
      <div class="row-clip">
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
      </div>
      <ChatActionsView
        actions={actions}
        title={session.title}
        running={running}
        variant="row"
        onConfirm={remove}
      />
    </li>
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
  const known = useRef<ReadonlySet<string> | null>(null)
  const [entering, setEntering] = useState<readonly string[]>([])
  // Before paint, so a new row never shows at full size for a frame first.
  useLayoutEffect(() => {
    const ids = props.sessions.map((session) => session.id)
    if (known.current === null && ids.length === 0) return
    const fresh = freshIds(known.current, ids)
    known.current = new Set(ids)
    if (fresh.length > 0) setEntering((current) => [...current, ...fresh])
  }, [props.sessions])
  const row = (session: SessionSummary) => (
    <Row
      key={session.id}
      session={session}
      selected={session.id === props.selectedId}
      now={props.now}
      entering={entering.includes(session.id)}
      onSelect={() => {
        props.onSelect(session.id)
      }}
      onEntered={() => {
        setEntering((current) => current.filter((id) => id !== session.id))
      }}
      onDelete={(stop) => props.onDelete(session.id, stop)}
    />
  )

  return (
    <aside class="sidebar" aria-label="Chats">
      <div class="brand">
        <span class="star-ring">
          <span class="star-dot" />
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
        aria-current={props.view === 'needs' ? 'page' : undefined}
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
      {props.manage === undefined ? (
        <div class="caption side-caption">Projects</div>
      ) : (
        <ProjectAdd
          create={props.manage.create}
          onCreated={(project) => {
            props.onNew(project.id)
          }}
        />
      )}
      <nav class="side-scroll">
        {props.projects.map((project) => (
          <ProjectGroup
            key={project.id}
            project={project}
            manage={props.manage}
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
          </ProjectGroup>
        ))}
      </nav>
    </aside>
  )
}
