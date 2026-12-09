import type { ChatActions } from './chat-actions.js'

export interface MenuEntry {
  readonly id: string
  readonly label: string
  readonly danger?: boolean
}

/** The floating list shared by the sidebar's project menus (placed by `useChatActions`). */
export function ProjectMenuList(props: {
  readonly actions: ChatActions
  readonly label: string
  readonly entries: readonly MenuEntry[]
  readonly onPick: (id: string) => void
}) {
  const { actions } = props
  return (
    <ul
      ref={actions.menu.list}
      class="menu chat-menu"
      style={actions.style}
      role="menu"
      aria-label={props.label}
      onKeyDown={actions.menu.onKeyDown}
    >
      {props.entries.map((entry) => (
        <li role="none" key={entry.id}>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            class={entry.danger === true ? 'opt opt-danger' : 'opt'}
            onClick={() => {
              props.onPick(entry.id)
            }}
          >
            {entry.label}
          </button>
        </li>
      ))}
    </ul>
  )
}
