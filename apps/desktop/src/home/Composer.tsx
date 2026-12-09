import { type ModelSummary, type Skill, type StartTurnBody } from '@sirus/app-api'
import { useEffect, useRef, useState } from 'preact/hooks'
import { keyIntent } from '../ui/keys.js'
import { ArrowUpIcon, CrossIcon, StopIcon } from '../ui/icons.js'
import { ModelPicker } from './ModelPicker.js'
import { PlusMenu } from './plus-menu.js'
import { SKILL_META, SkillIcon } from './skill-meta.js'
import { fitHeight, watchWidth } from './composer-grow.js'

/** The field grows with its text up to this height, then scrolls. */
const MAX_FIELD_HEIGHT = 180

interface Props {
  readonly running: boolean
  readonly models: readonly ModelSummary[]
  readonly defaultModel: string | undefined
  readonly defaultOrchestrator: boolean
  /** Resolves false when the send did not go through, so the text can come back. */
  readonly onSend: (body: StartTurnBody) => Promise<boolean>
  readonly onStop: () => void
}

/** Pure: the request body the composer sends. */
export function buildTurnBody(
  text: string,
  skill: Skill,
  model: string | undefined,
  orchestrator: boolean,
): StartTurnBody {
  return {
    text: text.trim(),
    skill,
    orchestrator,
    ...(model === undefined ? {} : { model }),
  }
}

/** The composer: a + menu and a mode chip in the field, the model and a privacy note below. */
export function Composer({
  running,
  models,
  defaultModel,
  defaultOrchestrator,
  onSend,
  onStop,
}: Props) {
  const [text, setText] = useState('')
  const [skill, setSkill] = useState<Skill>('auto')
  const [model, setModel] = useState<string | undefined>(undefined)
  const [orchestrator, setOrchestrator] = useState<boolean | undefined>(undefined)
  const field = useRef<HTMLTextAreaElement>(null)
  const sending = useRef(false)
  const canSend = text.trim() !== '' && !running

  useEffect(() => {
    if (field.current !== null) fitHeight(field.current, MAX_FIELD_HEIGHT)
  }, [text])

  useEffect(() => {
    const element = field.current
    if (element === null) return undefined
    return watchWidth(element, () => {
      fitHeight(element, MAX_FIELD_HEIGHT)
    })
  }, [])

  const send = (): void => {
    if (!canSend || sending.current) return
    const sent = text
    sending.current = true
    setText('')
    void Promise.resolve(
      onSend(
        buildTurnBody(sent, skill, model ?? defaultModel, orchestrator ?? defaultOrchestrator),
      ),
    )
      .catch(() => false)
      .then((ok) => {
        sending.current = false
        // A failed send gives the words back, unless something new has been typed since.
        if (!ok) setText((now) => (now === '' ? sent : now))
      })
  }

  return (
    <div class="composer-wrap" data-skill={skill}>
      <div class="composer" data-skill={skill}>
        <PlusMenu
          skill={skill}
          orchestrator={orchestrator ?? defaultOrchestrator}
          onSkill={setSkill}
          onOrchestrator={setOrchestrator}
        />
        {skill !== 'auto' && (
          <span class="composer-chip" role="group" aria-label={`Mode: ${SKILL_META[skill].label}`}>
            <SkillIcon skill={skill} />
            {SKILL_META[skill].label}
            <button
              type="button"
              class="composer-chip-x"
              aria-label="Back to Auto"
              onClick={() => {
                setSkill('auto')
              }}
            >
              <CrossIcon size={10} />
            </button>
          </span>
        )}
        <textarea
          ref={field}
          rows={1}
          value={text}
          placeholder={SKILL_META[skill].placeholder}
          aria-label="Message"
          onInput={(event) => {
            setText(event.currentTarget.value)
          }}
          onKeyDown={(event) => {
            if (keyIntent(event) === 'send') {
              event.preventDefault()
              send()
            }
          }}
        />
        {running ? (
          <button type="button" class="round round-stop" onClick={onStop} aria-label="Stop">
            <StopIcon size={14} />
          </button>
        ) : (
          <button type="button" class="round" disabled={!canSend} onClick={send} aria-label="Send">
            <ArrowUpIcon size={15} />
          </button>
        )}
      </div>
      <div class="composer-tools">
        <ModelPicker models={models} value={model ?? defaultModel} onChange={setModel} />
      </div>
      <p class="composer-note">Runs on your Mac.</p>
    </div>
  )
}
