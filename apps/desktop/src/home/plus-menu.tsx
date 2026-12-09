import { SKILLS, type Skill } from '@sirus/app-api'
import { CheckIcon, PlusIcon } from '../ui/icons.js'
import { useAnchoredMenu } from './composer-menu.js'
import { SKILL_META, SkillIcon } from './skill-meta.js'

interface Props {
  readonly skill: Skill
  readonly orchestrator: boolean
  readonly onSkill: (skill: Skill) => void
  readonly onOrchestrator: (on: boolean) => void
}

const ROW = '[role="menuitemradio"], [role="menuitemcheckbox"]'

interface RowProps {
  readonly name: Skill
  readonly selected: boolean
  readonly onPick: () => void
}

function ModeRow({ name, selected, onPick }: RowProps) {
  return (
    <li role="none" data-skill={name}>
      <button
        type="button"
        role="menuitemradio"
        tabIndex={-1}
        aria-checked={selected}
        class="opt"
        onClick={onPick}
      >
        <span class="plus-icon">
          <SkillIcon skill={name} />
        </span>
        <span class="opt-text">
          <span class="opt-name">{SKILL_META[name].label}</span>
          <span class="opt-meta plus-hint">{SKILL_META[name].hint}</span>
        </span>
        <span class="opt-check">{selected && <CheckIcon size={14} />}</span>
      </button>
    </li>
  )
}

/** The + button inside the field: a popover with the modes and the orchestrator switch. */
export function PlusMenu({ skill, orchestrator, onSkill, onOrchestrator }: Props) {
  const menu = useAnchoredMenu({
    items: ROW,
    selected: (el) =>
      el.getAttribute('aria-checked') === 'true' && el.getAttribute('role') === 'menuitemradio',
    clear: '.composer',
  })

  return (
    <div class="plus" ref={menu.root}>
      <button
        ref={menu.trigger}
        type="button"
        class="plus-btn"
        aria-label="Mode and options"
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={menu.toggle}
      >
        <PlusIcon size={16} />
      </button>
      {menu.open && (
        <ul
          ref={menu.list}
          class={menu.placement?.up === false ? 'menu plus-menu menu-down' : 'menu plus-menu'}
          style={menu.style}
          role="menu"
          aria-label="Composer options"
          onKeyDown={menu.onKeyDown}
        >
          <li role="presentation" class="menu-heading">
            Mode
          </li>
          {SKILLS.map((name) => (
            <ModeRow
              key={name}
              name={name}
              selected={skill === name}
              onPick={() => {
                onSkill(name)
                menu.close(true)
              }}
            />
          ))}
          <li role="separator" class="menu-sep" />
          <li role="none">
            <button
              type="button"
              role="menuitemcheckbox"
              tabIndex={-1}
              aria-checked={orchestrator}
              class="opt"
              onClick={() => {
                onOrchestrator(!orchestrator)
              }}
            >
              <span class="opt-text">
                <span class="opt-name">Orchestrator mode</span>
                <span class="opt-meta">Split big jobs across helpers</span>
              </span>
              <span class={orchestrator ? 'switch switch-on' : 'switch'} aria-hidden="true" />
            </button>
          </li>
        </ul>
      )}
    </div>
  )
}
