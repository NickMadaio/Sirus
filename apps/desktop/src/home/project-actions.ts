import type { ProjectSummary } from '@sirus/app-api'

export type ProjectActionId = 'reveal' | 'rename' | 'remove'

export interface ProjectActionItem {
  readonly id: ProjectActionId
  readonly label: string
  readonly danger: boolean
}

/** The ⋯ menu of a project row: General only shows its folder; the rest can also change. */
export function projectActionItems(
  kind: ProjectSummary['kind'],
  canReveal: boolean,
): readonly ProjectActionItem[] {
  const items: ProjectActionItem[] = []
  if (canReveal) items.push({ id: 'reveal', label: 'Show in Finder', danger: false })
  if (kind === 'folder') {
    items.push({ id: 'rename', label: 'Rename', danger: false })
    items.push({ id: 'remove', label: 'Remove from SIRUS', danger: true })
  }
  return items
}

export const removeTitle = (name: string): string => `Remove “${name}” from SIRUS?`

export const REMOVE_BODY = 'Its chats move to General. The folder and its files stay on your Mac.'
