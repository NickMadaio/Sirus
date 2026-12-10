import type { ComponentChildren } from 'preact'
import { BellIcon, BookIcon, FolderIcon, SearchIcon, SparkleIcon } from '../ui/icons.js'
import {
  AccessibilityIcon,
  ArrowLeftIcon,
  ChipIcon,
  InfoIcon,
  KeyboardIcon,
  MonitorIcon,
  PowerIcon,
  RefreshIcon,
} from '../ui/icons-settings.js'
import { GuardIcon } from '../ui/icons-modes.js'
import { Belt } from '../ui/icons-brand.js'
import { APP_VERSION } from './settings-sections/about.js'
import { visibleGroups, type PageId } from './settings-pages.js'
import { pageTint } from './settings-tints.js'

const ICONS: Readonly<Record<PageId, ComponentChildren>> = {
  shortcut: <KeyboardIcon size={16} />,
  models: <ChipIcon size={16} />,
  quit: <PowerIcon size={16} />,
  folders: <FolderIcon size={16} />,
  brain: <BookIcon size={16} />,
  skills: <SparkleIcon size={16} />,
  permissions: <GuardIcon size={16} />,
  computer: <MonitorIcon size={16} />,
  access: <AccessibilityIcon size={16} />,
  search: <SearchIcon size={16} />,
  notifications: <BellIcon size={16} />,
  setup: <RefreshIcon size={16} />,
  about: <InfoIcon size={16} />,
}

interface Props {
  readonly current: PageId
  readonly inShell: boolean
  readonly onSelect: (id: PageId) => void
  readonly onHome: () => void
}

/** The left column: a Home pill, the title, grouped rows, and the version at the bottom. */
export function SettingsNav({ current, inShell, onSelect, onHome }: Props) {
  return (
    <aside class="s-nav sp-rise" style={{ '--i': 0 }}>
      <button type="button" class="s-home" onClick={onHome}>
        <ArrowLeftIcon size={14} />
        Home
      </button>
      <h2 class="s-nav-title">Settings</h2>
      <nav aria-label="Settings pages">
        {visibleGroups(inShell).map((group) => (
          <div key={group.label} class="s-group">
            <span class="s-group-label">{group.label}</span>
            {group.pages.map((page) => (
              <button
                key={page.id}
                type="button"
                class={page.id === current ? 's-nav-row is-on' : 's-nav-row'}
                aria-current={page.id === current ? 'page' : undefined}
                style={{ '--page-rgb': pageTint(page.id) }}
                onClick={() => {
                  onSelect(page.id)
                }}
              >
                <span class="s-nav-icon" aria-hidden="true">
                  {ICONS[page.id]}
                </span>
                {page.label}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <Belt class="s-belt" size={22} />
      <div class="s-nav-foot">
        <span class="s-version">SIRUS {APP_VERSION}</span>
        <button
          type="button"
          class="s-nav-link"
          onClick={() => {
            onSelect('about')
          }}
        >
          Learn more
        </button>
      </div>
    </aside>
  )
}
