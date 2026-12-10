import type { PermissionMode } from '@sirus/contracts'
import { CheckIcon, ChevronIcon } from '../ui/icons.js'
import { ModeIcon } from '../ui/icons-modes.js'
import { useAnchoredMenu } from './composer-menu.js'
import { MODES, modeInfo } from './permission-modes.js'

interface Props {
  readonly mode: PermissionMode
  readonly onChange: (mode: PermissionMode) => void
}

/** The chip beside the model button: how much SIRUS asks first, and a menu of the five modes. */
export function ModePicker({ mode, onChange }: Props) {
  const menu = useAnchoredMenu({
    items: '[role="menuitemradio"]',
    selected: (el) => el.getAttribute('aria-checked') === 'true',
    clear: '.composer-wrap',
  })
  const { open, placement } = menu
  const info = modeInfo(mode)

  return (
    <div class="picker mode-picker" ref={menu.root} data-mode={mode}>
      <button
        ref={menu.trigger}
        type="button"
        class="picker-btn mode-btn"
        aria-label={`Permissions: ${info.label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="How much SIRUS asks first (Shift+Tab to change)"
        onMouseDown={menu.holdFocus}
        onClick={menu.toggle}
      >
        <ModeIcon mode={mode} size={13} />
        <span>{info.label}</span>
        <ChevronIcon size={12} class="chev chev-down" />
      </button>
      {open && (
        <ul
          ref={menu.list}
          class={placement?.up === false ? 'menu mode-menu menu-down' : 'menu mode-menu'}
          style={menu.style}
          role="menu"
          aria-label="Permissions"
          onMouseDown={menu.holdFocus}
          onKeyDown={menu.onKeyDown}
        >
          {MODES.map((entry) => (
            <li role="none" key={entry.id} data-mode={entry.id}>
              <button
                type="button"
                role="menuitemradio"
                tabIndex={-1}
                aria-checked={entry.id === mode}
                class="opt"
                onClick={() => {
                  onChange(entry.id)
                  menu.close(true)
                }}
              >
                <span class="plus-icon mode-icon">
                  <ModeIcon mode={entry.id} />
                </span>
                <span class="opt-text">
                  <span class="opt-name">{entry.label}</span>
                  <span class="opt-meta mode-blurb">{entry.blurb}</span>
                </span>
                <span class="opt-check">{entry.id === mode && <CheckIcon size={14} />}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
