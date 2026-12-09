import type { CreateProjectBody, ProjectSummary } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import type { ProjectResult } from '../state/projects.js'
import { ChevronIcon, FolderIcon, GeneralIcon, PlusIcon } from '../ui/icons.js'
import { ProjectActions } from './project-actions-menu.js'
import { ProjectRename } from './project-rename.js'

export interface ProjectManage {
  readonly create: (body: CreateProjectBody) => Promise<ProjectResult>
  readonly rename: (id: string, name: string) => Promise<ProjectResult>
  readonly remove: (id: string) => Promise<ProjectResult>
}
interface Props {
  readonly project: ProjectSummary
  readonly children: preact.ComponentChildren
  readonly collapsed: boolean
  readonly over: boolean
  readonly manage: ProjectManage | undefined
  readonly onToggle: () => void
  readonly onNew: () => void
  readonly onOver: (over: boolean) => void
  readonly onDrop: (sessionId: string) => void
}

/** One project in the sidebar: its heading, its ⋯ menu and its chats. */
export function ProjectGroup(props: Props) {
  const { project, manage } = props
  const [renaming, setRenaming] = useState(false)
  const general = project.kind === 'general'
  return (
    <section
      class={props.over ? 'group group-over' : 'group'}
      onDragOver={(event) => {
        event.preventDefault()
        props.onOver(true)
      }}
      onDragLeave={() => {
        props.onOver(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        props.onOver(false)
        const id = event.dataTransfer?.getData('text/plain')
        if (id !== undefined && id !== '') props.onDrop(id)
      }}
    >
      <div class="group-head">
        {renaming && manage !== undefined ? (
          <ProjectRename
            name={project.name}
            onSave={(name) => manage.rename(project.id, name)}
            onDone={() => {
              setRenaming(false)
            }}
          />
        ) : (
          <button
            type="button"
            class="group-toggle"
            aria-expanded={!props.collapsed}
            onClick={props.onToggle}
          >
            <ChevronIcon size={11} class={props.collapsed ? 'chev' : 'chev chev-open'} />
            {general ? <GeneralIcon size={13} /> : <FolderIcon size={13} />}
            <span>{project.name}</span>
            <span class="group-count">{project.sessionCount}</span>
          </button>
        )}
        <button
          type="button"
          class="icon-btn"
          aria-label={`New chat in ${project.name}`}
          onClick={props.onNew}
        >
          <PlusIcon size={13} />
        </button>
        {manage !== undefined && !renaming && (
          <ProjectActions
            project={project}
            onRename={() => {
              setRenaming(true)
            }}
            {...(general ? {} : { onRemove: () => manage.remove(project.id) })}
          />
        )}
      </div>
      {!props.collapsed && <ul class="rows">{props.children}</ul>}
    </section>
  )
}
