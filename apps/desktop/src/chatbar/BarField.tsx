import type { Skill } from '@sirus/app-api'
import type { RefObject } from 'preact'
import { PlusMenu } from '../home/plus-menu.js'
import { SKILL_META, SkillIcon } from '../home/skill-meta.js'
import { ArrowUpIcon, CrossIcon, StopIcon } from '../ui/icons.js'
import { BinaryMark } from '../ui/icons-brand.js'
import { keyIntent } from '../ui/keys.js'

interface Props {
  readonly text: string
  readonly skill: Skill
  readonly orchestrator: boolean
  readonly orchestratorNote?: string | undefined
  readonly running: boolean
  readonly inputRef: RefObject<HTMLTextAreaElement | null>
  readonly onText: (text: string) => void
  readonly onSkill: (skill: Skill) => void
  readonly onOrchestrator: (on: boolean) => void
  readonly onSubmit: () => void
  readonly onStop: () => void
}

/** The mode chip, removable with its cross. Same look as the home composer's. */
function ModeChip({ skill, onClear }: { readonly skill: Skill; readonly onClear: () => void }) {
  return (
    <span class="composer-chip" role="group" aria-label={`Mode: ${SKILL_META[skill].label}`}>
      <SkillIcon skill={skill} />
      {SKILL_META[skill].label}
      <button type="button" class="composer-chip-x" aria-label="Back to Auto" onClick={onClear}>
        <CrossIcon size={10} />
      </button>
    </span>
  )
}

/** The input row: star mark, + menu, mode chip, the text and the send or stop button. */
export function BarField(props: Props) {
  const { text, skill, running, onSkill } = props
  return (
    <div class="bar-input">
      <span class="bar-star" aria-hidden="true">
        <BinaryMark size={18} />
      </span>
      <PlusMenu
        skill={skill}
        orchestrator={props.orchestrator}
        onSkill={onSkill}
        onOrchestrator={props.onOrchestrator}
        orchestratorNote={props.orchestratorNote}
      />
      {skill !== 'auto' && (
        <ModeChip
          skill={skill}
          onClear={() => {
            onSkill('auto')
          }}
        />
      )}
      <textarea
        ref={props.inputRef}
        rows={1}
        value={text}
        placeholder={SKILL_META[skill].placeholder}
        aria-label="Ask SIRUS"
        onInput={(event) => {
          props.onText(event.currentTarget.value)
        }}
        onKeyDown={(event) => {
          if (keyIntent(event) === 'send') {
            event.preventDefault()
            props.onSubmit()
          }
        }}
      />
      {running ? (
        <button type="button" class="round round-stop" aria-label="Stop" onClick={props.onStop}>
          <StopIcon size={13} />
        </button>
      ) : (
        <button
          type="button"
          class="round"
          aria-label="Send"
          disabled={text.trim() === ''}
          onClick={props.onSubmit}
        >
          <ArrowUpIcon size={14} />
        </button>
      )}
    </div>
  )
}
