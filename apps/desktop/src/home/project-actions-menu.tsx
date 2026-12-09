import type { ProjectSummary } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import type { ProjectResult } from '../state/projects.js'
import { bridge } from '../ui/bridge.js'
import { DotsIcon } from './chat-actions-menu.js'
import { useChatActions } from './chat-actions.js'
import { ConfirmPopover } from './confirm-popover.js'
import {
  projectActionItems,
  REMOVE_BODY,
  removeTitle,
  type ProjectActionId,
} from './project-actions.js'
import { ProjectMenuList } from './project-menu-list.js'

const POPOVER_SIZE = { width: 252, height: 180 }

interface Props {
  readonly project: ProjectSummary
  readonly onRename: () => void
  /** Only given for folder projects: General cannot be removed. */
  readonly onRemove?: () => Promise<ProjectResult>
}

/** The ⋯ button of a project row: Show in Finder, Rename, Remove from SIRUS. */
export function ProjectActions({ project, onRename, onRemove }: Props) {
  const reveal = bridge().revealFolder
  const entries = projectActionItems(project.kind, reveal !== undefined)
  const actions = useChatActions(POPOVER_SIZE)
  const [error, setError] = useState<string | undefined>(undefined)
  if (entries.length === 0) return null
  const { menu } = actions

  const pick = (id: string): void => {
    const action = id as ProjectActionId
    if (action === 'remove') {
      actions.askDelete()
      return
    }
    menu.close(false)
    if (action === 'rename') onRename()
    else void reveal?.(project.folder).catch(() => undefined)
  }
  const remove = (): void => {
    setError(undefined)
    void onRemove?.().then((result) => {
      if (result.ok) actions.done()
      else setError(result.message)
    })
  }

  return (
    <div class="chat-actions chat-actions-project" ref={menu.root}>
      <button
        ref={menu.trigger}
        type="button"
        class="chat-actions-btn"
        aria-label={`Actions for ${project.name}`}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={menu.toggle}
      >
        <DotsIcon />
      </button>
      {menu.open && (
        <ProjectMenuList
          actions={actions}
          label="Project actions"
          entries={entries}
          onPick={pick}
        />
      )}
      {actions.confirming && (
        <ConfirmPopover
          title={removeTitle(project.name)}
          body={REMOVE_BODY}
          confirmLabel="Remove"
          danger
          style={actions.style}
          error={error}
          onConfirm={remove}
          onCancel={() => {
            setError(undefined)
            actions.cancel()
          }}
        />
      )}
    </div>
  )
}
