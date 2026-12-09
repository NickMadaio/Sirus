import { SKILLS, type ModelSummary, type Skill, type StartTurnBody } from '@sirus/app-api'
import { useEffect, useRef, useState } from 'preact/hooks'
import { keyIntent } from '../ui/keys.js'
import { ArrowUpIcon, StopIcon } from '../ui/icons.js'
import { ModelPicker } from './ModelPicker.js'
import { SKILL_META, SkillIcon } from './skill-meta.js'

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

/** The ruled composer: a textarea on an underline, skill, model and orchestrator controls below. */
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
    const element = field.current
    if (element === null) return
    element.style.height = 'auto'
    element.style.height = `${String(Math.min(element.scrollHeight, 180))}px`
  }, [text])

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
        {skill !== 'auto' && (
          <span class="composer-skill" aria-hidden="true">
            <SkillIcon skill={skill} />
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
        <div class="seg" role="radiogroup" aria-label="Skill">
          {SKILLS.map((name) => (
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={skill === name}
              class={skill === name ? 'seg-on' : ''}
              onClick={() => {
                setSkill(name)
              }}
            >
              <SkillIcon skill={name} />
              {SKILL_META[name].label}
            </button>
          ))}
        </div>
        <ModelPicker models={models} value={model ?? defaultModel} onChange={setModel} />
        <label class="check">
          <input
            type="checkbox"
            checked={orchestrator ?? defaultOrchestrator}
            onChange={(event) => {
              setOrchestrator(event.currentTarget.checked)
            }}
          />
          <span>Orchestrator mode</span>
        </label>
      </div>
    </div>
  )
}
