import type { SkillInfo } from '@sirus/app-api'
import { useRef } from 'preact/hooks'
import { SparkleIcon } from '../ui/icons.js'
import { styleFor, usePlacement, useOutsideClose } from './composer-menu.js'

interface Props {
  readonly skills: readonly SkillInfo[]
  readonly active: number
  /** The id of the list, so the field can point at the highlighted row. */
  readonly listId: string
  readonly onPick: (name: string) => void
  readonly onHover: (index: number) => void
  readonly onClose: () => void
}

/** The id of a row, for `aria-activedescendant` on the field. */
export function optionId(listId: string, index: number): string {
  return `${listId}-${String(index)}`
}

/**
 * The skills that match `/…`, in a small popover above the composer. Focus stays in the field:
 * the rows are options of a listbox that the field points at.
 */
export function SlashPopover({ skills, active, listId, onPick, onHover, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const placement = usePlacement(true, root, '.composer-wrap', () => undefined)
  useOutsideClose(true, root, onClose)
  const up = placement?.up !== false
  return (
    <div class="slash-anchor" ref={root}>
      <div
        id={listId}
        class={up ? 'menu slash-menu' : 'menu slash-menu menu-down'}
        style={styleFor(placement)}
        role="listbox"
        aria-label="Skills"
      >
        {skills.map((skill, index) => (
          <div
            key={skill.name}
            id={optionId(listId, index)}
            role="option"
            aria-selected={index === active}
            class={index === active ? 'opt slash-opt is-active' : 'opt slash-opt'}
            onMouseDown={(event) => {
              event.preventDefault()
            }}
            onMouseMove={() => {
              if (index !== active) onHover(index)
            }}
            onClick={() => {
              onPick(skill.name)
            }}
          >
            <span class="plus-icon plus-icon-gold">
              <SparkleIcon size={14} />
            </span>
            <span class="opt-text">
              <span class="opt-name">/{skill.name}</span>
              <span class="opt-meta plus-clamp">{skill.description}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
