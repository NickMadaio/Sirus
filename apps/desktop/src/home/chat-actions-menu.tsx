import { useChatActions, type ChatActions } from './chat-actions.js'
import { ConfirmPopover } from './confirm-popover.js'

/** The size the popovers are placed for (styles/chat-actions.css keeps them within it). */
const POPOVER_SIZE = { width: 252, height: 132 }

function DotsIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <circle cx="3" cy="8" r="1.3" />
      <circle cx="8" cy="8" r="1.3" />
      <circle cx="13" cy="8" r="1.3" />
    </svg>
  )
}

export interface ChatActionsViewProps {
  readonly actions: ChatActions
  readonly title: string
  /** A turn is running: the confirmation offers "Stop and delete". */
  readonly running: boolean
  readonly variant: 'row' | 'header'
  readonly onConfirm: () => void
}

/** The ⋯ button, its menu and the delete confirmation for one chat. */
export function ChatActionsView({
  actions,
  title,
  running,
  variant,
  onConfirm,
}: ChatActionsViewProps) {
  const { menu } = actions
  return (
    <div class={`chat-actions chat-actions-${variant}`} ref={menu.root}>
      <button
        ref={menu.trigger}
        type="button"
        class="chat-actions-btn"
        aria-label={`Actions for ${title}`}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={menu.toggle}
      >
        <DotsIcon />
      </button>
      {menu.open && (
        <ul
          ref={menu.list}
          class="menu chat-menu"
          style={actions.style}
          role="menu"
          aria-label="Chat actions"
          onKeyDown={menu.onKeyDown}
        >
          <li role="none">
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              class="opt opt-danger"
              onClick={actions.askDelete}
            >
              Delete chat
            </button>
          </li>
        </ul>
      )}
      {actions.confirming && (
        <ConfirmPopover
          title="Delete this chat?"
          body={
            running
              ? "It is still running. SIRUS stops it, then moves it to SIRUS's trash folder."
              : "It moves to SIRUS's trash folder."
          }
          confirmLabel={running ? 'Stop and delete' : 'Delete'}
          danger
          style={actions.style}
          onConfirm={() => {
            actions.done()
            onConfirm()
          }}
          onCancel={actions.cancel}
        />
      )}
    </div>
  )
}

/** The thread header's own ⋯ menu. The sidebar rows build theirs from the same pieces. */
export function HeaderChatActions(props: {
  readonly title: string
  readonly running: boolean
  readonly onDelete: () => void
}) {
  const actions = useChatActions(POPOVER_SIZE)
  return (
    <ChatActionsView
      actions={actions}
      title={props.title}
      running={props.running}
      variant="header"
      onConfirm={props.onDelete}
    />
  )
}

export { POPOVER_SIZE }
