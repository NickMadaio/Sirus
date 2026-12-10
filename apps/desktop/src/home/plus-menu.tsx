import { SKILLS, type Skill, type SkillInfo } from '@sirus/app-api'
import { CheckIcon, PlusIcon, SparkleIcon } from '../ui/icons.js'
import { useAnchoredMenu } from './composer-menu.js'
import { SKILL_META, SkillIcon } from './skill-meta.js'

interface Props {
  readonly skill: Skill
  readonly orchestrator: boolean
  readonly onSkill: (skill: Skill) => void
  readonly onOrchestrator: (on: boolean) => void
  /** Why the switch cannot be used (the model is missing, Ollama is too old); it is then off and inert. */
  readonly orchestratorNote?: string | undefined
  /** The user's skills that are on for this chat. The group is left out when there are none. */
  readonly userSkills?: readonly SkillInfo[]
  /** The user skill picked for the next message. */
  readonly userSkill?: string | undefined
  readonly onUserSkill?: (name: string | undefined) => void
  /** The menu is opening: a good moment to refresh the list. */
  readonly onOpen?: () => void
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

interface UserSkillRowProps {
  readonly skill: SkillInfo
  readonly selected: boolean
  readonly onPick: () => void
}

function UserSkillRow({ skill, selected, onPick }: UserSkillRowProps) {
  return (
    <li role="none" data-user-skill={skill.name}>
      <button
        type="button"
        role="menuitemradio"
        tabIndex={-1}
        aria-checked={selected}
        class="opt"
        title={skill.description}
        onClick={onPick}
      >
        <span class="plus-icon plus-icon-gold">
          <SparkleIcon size={14} />
        </span>
        <span class="opt-text">
          <span class="opt-name">{skill.name}</span>
          <span class="opt-meta plus-hint plus-clamp">{skill.description}</span>
        </span>
        <span class="opt-check">{selected && <CheckIcon size={14} />}</span>
      </button>
    </li>
  )
}

/** Runs the open hook; a throw is swallowed so the menu still shows. */
function tryOpen(hook: (() => void) | undefined): void {
  try {
    hook?.()
  } catch {
    // The list stays as it was.
  }
}

/** The + button inside the field: a popover with the modes, your skills and the orchestrator switch. */
export function PlusMenu({
  skill,
  orchestrator,
  onSkill,
  onOrchestrator,
  orchestratorNote,
  userSkills = [],
  userSkill,
  onUserSkill,
  onOpen,
}: Props) {
  const blocked = orchestratorNote !== undefined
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
        onMouseDown={menu.holdFocus}
        onClick={() => {
          const opening = !menu.open
          menu.toggle()
          // A failing refresh must never keep the menu from opening.
          if (opening) tryOpen(onOpen)
        }}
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
          onMouseDown={menu.holdFocus}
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
          {userSkills.length > 0 && onUserSkill !== undefined && (
            <>
              <li role="separator" class="menu-sep" />
              <li role="presentation" class="menu-heading">
                Skills
              </li>
              {userSkills.map((entry) => (
                <UserSkillRow
                  key={entry.name}
                  skill={entry}
                  selected={userSkill === entry.name}
                  onPick={() => {
                    onUserSkill(userSkill === entry.name ? undefined : entry.name)
                    menu.close(true)
                  }}
                />
              ))}
            </>
          )}
          <li role="separator" class="menu-sep" />
          <li role="none">
            <button
              type="button"
              role="menuitemcheckbox"
              tabIndex={-1}
              aria-checked={orchestrator && !blocked}
              aria-disabled={blocked}
              class="opt"
              onClick={() => {
                if (!blocked) onOrchestrator(!orchestrator)
              }}
            >
              <span class="opt-text">
                <span class="opt-name">Orchestrator mode</span>
                <span class="opt-meta">
                  {orchestratorNote ?? 'A small model picks the skill and model'}
                </span>
              </span>
              <span
                class={orchestrator && !blocked ? 'switch switch-on' : 'switch'}
                aria-hidden="true"
              />
            </button>
          </li>
        </ul>
      )}
    </div>
  )
}
