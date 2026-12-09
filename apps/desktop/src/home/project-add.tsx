import type { CreateProjectBody, ProjectSummary } from '@sirus/app-api'
import { useEffect, useState } from 'preact/hooks'
import type { ProjectResult } from '../state/projects.js'
import { bridge } from '../ui/bridge.js'
import { PlusIcon } from '../ui/icons.js'
import { useChatActions } from './chat-actions.js'
import { NewFolderCard } from './new-folder-card.js'
import { ProjectMenuList, type MenuEntry } from './project-menu-list.js'

const SIZE = { width: 264, height: 210 }
const NOTE_MS = 6000

/** The entries of the + menu; Choose folder needs a native dialog, so it is hidden without one. */
export function addMenuEntries(canPick: boolean): readonly MenuEntry[] {
  return canPick
    ? [
        { id: 'new', label: 'New folder…' },
        { id: 'choose', label: 'Choose folder…' },
      ]
    : [{ id: 'new', label: 'New folder…' }]
}

interface Props {
  readonly create: (body: CreateProjectBody) => Promise<ProjectResult>
  /** A project was made: the caller starts a chat in it. */
  readonly onCreated: (project: ProjectSummary) => void
}

/** The "Projects" heading with its + button: New folder… and Choose folder…. */
export function ProjectAdd({ create, onCreated }: Props) {
  const actions = useChatActions(SIZE)
  const [note, setNote] = useState<string | undefined>(undefined)
  const pickFolder = bridge().pickFolder
  const { menu } = actions

  useEffect(() => {
    if (note === undefined) return undefined
    const timer = setTimeout(() => {
      setNote(undefined)
    }, NOTE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [note])

  const make = async (body: CreateProjectBody): Promise<ProjectResult> => {
    const result = await create(body)
    if (result.ok && result.project !== undefined) onCreated(result.project)
    return result
  }

  const choose = async (): Promise<void> => {
    try {
      const folder = await pickFolder?.()
      if (folder === null || folder === undefined) return
      const result = await make({ mode: 'select', folder })
      if (!result.ok) setNote(result.message)
    } catch {
      setNote('Could not open the folder chooser.')
    }
  }

  const pick = (id: string): void => {
    setNote(undefined)
    if (id === 'new') {
      actions.askDelete()
      return
    }
    menu.close(false)
    void choose()
  }

  return (
    <>
      <div class="side-head">
        <span class="caption">Projects</span>
        <div class="chat-actions" ref={menu.root}>
          <button
            ref={menu.trigger}
            type="button"
            class="icon-btn"
            aria-label="Add a project"
            aria-haspopup="menu"
            aria-expanded={menu.open}
            onClick={menu.toggle}
          >
            <PlusIcon size={13} />
          </button>
          {menu.open && (
            <ProjectMenuList
              actions={actions}
              label="Add a project"
              entries={addMenuEntries(pickFolder !== undefined)}
              onPick={pick}
            />
          )}
          {actions.confirming && (
            <NewFolderCard style={actions.style} onCreate={make} onClose={actions.done} />
          )}
        </div>
      </div>
      {note !== undefined && (
        <p class="side-note" role="alert">
          {note}
        </p>
      )}
    </>
  )
}
