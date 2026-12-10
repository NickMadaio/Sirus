import { type ModelSummary, type Skill, type StartTurnBody } from '@sirus/app-api'
import { useEffect, useRef, useState } from 'preact/hooks'
import { keyIntent } from '../ui/keys.js'
import { BinaryMark } from '../ui/icons-brand.js'
import { ArrowUpIcon, CrossIcon, SparkleIcon, StopIcon } from '../ui/icons.js'
import type { PermissionMode } from '@sirus/contracts'
import { ResumeGhost, RESUME_GHOST_ID, type Resume } from './ResumeGhost.js'
import { ModePicker } from './ModePicker.js'
import { ModelPicker } from './ModelPicker.js'
import { nextMode } from './permission-modes.js'
import { PlusMenu } from './plus-menu.js'
import { SKILL_META, SkillIcon } from './skill-meta.js'
import { fitHeight, watchWidth } from './composer-grow.js'
import { fitHint } from './memory-view.js'
import { useModelLoad } from './use-model-load.js'
import type { UnloadResult } from '../state/unload-result.js'
import { usableSkills } from './skill-rules.js'
import { optionId, SlashPopover } from './slash-popover.js'
import { useSkillList, type LoadSkills } from './use-skill-list.js'
import { useSlash } from './use-slash.js'

const SLASH_LIST_ID = 'slash-skills'

/** The field grows with its text up to this height, then scrolls. */
const MAX_FIELD_HEIGHT = 180

interface Props {
  readonly running: boolean
  readonly models: readonly ModelSummary[]
  readonly defaultModel: string | undefined
  /** The saved setting, or what "auto" gives: only what the switch shows. It is never sent. */
  readonly defaultOrchestrator: boolean
  /** Why the + menu's switch cannot be used right now (the model is not installed, Ollama too old). */
  readonly orchestratorNote?: string | undefined
  /** The + menu's orchestrator switch was used: save it as the setting, so both stay the same. */
  readonly onOrchestratorChange?: ((on: boolean) => void) | undefined
  /** How much the open chat asks first. Absent where there is no core to set it on. */
  readonly mode?: PermissionMode
  readonly onMode?: (mode: PermissionMode) => void
  /** Resolves false when the send did not go through, so the text can come back. */
  readonly onSend: (body: StartTurnBody) => Promise<boolean>
  readonly onStop: () => void
  /** Lists the user's skills for a project (`GET /api/skills`). Without it there are none. */
  readonly loadSkills?: LoadSkills
  /** The project the chat belongs to, for its own skills. */
  readonly projectId?: string
  /** The open chat: a skill picked for one chat is not carried to another. */
  readonly sessionId?: string | null
  /** Load a model that fits, from the model list. Absent where there is no core to ask. */
  readonly onLoadModel?: (name: string) => Promise<string | null>
  /** Unload a loaded model (another app's only once the user confirms). Absent where there is no core to ask. */
  readonly onUnloadModel?: (name: string, confirmed?: boolean) => Promise<UnloadResult>
  /** The latest chat, offered on the empty home: Tab on an empty field opens it. */
  readonly resume?: Resume | undefined
}

/** An input method is mid-composition: its keys are not ours. */
function composing(event: KeyboardEvent): boolean {
  // 229 is what some browsers send for a key swallowed by an input method.
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- no other signal on those
  return event.isComposing || event.keyCode === 229
}

/** Pure: the request body the composer sends. */
export function buildTurnBody(
  text: string,
  skill: Skill,
  model: string | undefined,
  /** Set only when the user used the switch in this composer; otherwise the saved setting applies. */
  orchestrator: boolean | undefined,
  userSkill?: string,
): StartTurnBody {
  return {
    text: text.trim(),
    skill,
    ...(orchestrator === undefined ? {} : { orchestrator }),
    ...(model === undefined ? {} : { model }),
    ...(userSkill === undefined ? {} : { userSkill }),
  }
}

/** The composer: a + menu and a mode chip in the field, the model and a privacy note below. */
export function Composer({
  running,
  models,
  defaultModel,
  defaultOrchestrator,
  orchestratorNote,
  onOrchestratorChange,
  mode,
  onMode,
  onSend,
  onStop,
  loadSkills,
  projectId,
  sessionId,
  onLoadModel,
  onUnloadModel,
  resume,
}: Props) {
  const [text, setText] = useState('')
  const [skill, setSkill] = useState<Skill>('auto')
  const [model, setModel] = useState<string | undefined>(undefined)
  const [orchestrator, setOrchestrator] = useState<boolean | undefined>(undefined)
  const [userSkill, setUserSkill] = useState<string | undefined>(undefined)
  const { skills, refresh } = useSkillList(loadSkills, projectId)
  const usable = usableSkills(skills)
  const slash = useSlash(text, usable)
  const field = useRef<HTMLTextAreaElement>(null)
  const sending = useRef(false)
  // The setting changed (Settings, or this menu once saved): follow it, drop the local override.
  useEffect(() => {
    setOrchestrator(undefined)
  }, [defaultOrchestrator])
  const modelLoad = useModelLoad(onLoadModel)
  const modelUnload = useModelLoad(onUnloadModel, 'unload')
  const chosen = model ?? defaultModel
  // A model picked from the list loads at once; the send waits until it is loaded or has failed.
  const waitingOnLoad = modelLoad.loading !== null && modelLoad.loading === chosen
  const ghost = resume !== undefined && text === '' && !running
  const canSend = text.trim() !== '' && !running && !waitingOnLoad

  const chooseModel = (name: string): void => {
    setModel(name)
    modelLoad.clearProblem()
    const info = models.find((entry) => entry.name === name)
    if (info === undefined || info.loaded) return
    if (fitHint(info)?.fits === false) return
    modelLoad.start(name)
  }

  // A skill picked for one chat or project is dropped when the chat or project changes, and when
  // the skill is no longer in the list (it was removed, switched off, or lost its trust).
  useEffect(() => {
    setUserSkill(undefined)
  }, [projectId, sessionId])
  useEffect(() => {
    setUserSkill((now) =>
      now === undefined || usable.some((s) => s.name === now) ? now : undefined,
    )
  }, [skills])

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
    const sentSkill = userSkill
    // The text goes as typed: the core takes a leading `/name` off, and the chip is the userSkill.
    sending.current = true
    setText('')
    setUserSkill(undefined)
    void Promise.resolve(
      onSend(buildTurnBody(sent, skill, model ?? defaultModel, orchestrator, sentSkill)),
    )
      .catch(() => false)
      .then((ok) => {
        sending.current = false
        // A failed send gives the words and the skill back, unless something new came since.
        if (!ok) {
          setText((now) => (now === '' ? sent : now))
          setUserSkill((now) => now ?? sentSkill)
        }
      })
  }

  const pickSkill = (name: string): void => {
    setUserSkill(name)
    setText('')
    field.current?.focus()
  }

  return (
    <div class="composer-wrap" data-skill={skill}>
      {slash.open && (
        <SlashPopover
          skills={slash.matches}
          active={slash.active}
          listId={SLASH_LIST_ID}
          onPick={pickSkill}
          onHover={slash.setActive}
          onClose={slash.dismiss}
        />
      )}
      <div class="composer" data-skill={skill}>
        {running ? (
          <span class="composer-orbit" aria-hidden="true" />
        ) : (
          <BinaryMark size={20} class="composer-mark" />
        )}
        <PlusMenu
          skill={skill}
          orchestrator={orchestrator ?? defaultOrchestrator}
          orchestratorNote={orchestratorNote}
          onSkill={setSkill}
          onOrchestrator={(on) => {
            setOrchestrator(on)
            onOrchestratorChange?.(on)
          }}
          userSkills={usable}
          userSkill={userSkill}
          onUserSkill={setUserSkill}
          onOpen={refresh}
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
        {userSkill !== undefined && (
          <span class="composer-chip skill-chip" role="group" aria-label={`Skill: ${userSkill}`}>
            <SparkleIcon size={12} />
            <span class="skill-chip-name">{userSkill}</span>
            <button
              type="button"
              class="composer-chip-x"
              aria-label={`Remove the ${userSkill} skill`}
              onClick={() => {
                setUserSkill(undefined)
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
          aria-describedby={ghost ? RESUME_GHOST_ID : undefined}
          aria-controls={slash.open ? SLASH_LIST_ID : undefined}
          aria-autocomplete={slash.open ? 'list' : undefined}
          aria-activedescendant={slash.open ? optionId(SLASH_LIST_ID, slash.active) : undefined}
          onInput={(event) => {
            setText(event.currentTarget.value)
          }}
          onKeyDown={(event) => {
            if (slash.onKey(event, pickSkill)) return
            // Shift+Tab steps through the permission modes instead of leaving the field.
            if (
              event.key === 'Tab' &&
              event.shiftKey &&
              mode !== undefined &&
              onMode !== undefined
            ) {
              event.preventDefault()
              onMode(nextMode(mode))
              return
            }
            if (event.key === 'Tab' && !event.shiftKey && !composing(event) && ghost) {
              event.preventDefault()
              resume.onResume()
              return
            }
            if (keyIntent(event) === 'send') {
              event.preventDefault()
              send()
            }
          }}
        />
        {ghost && <ResumeGhost label={resume.label} />}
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
        {mode !== undefined && onMode !== undefined && <ModePicker mode={mode} onChange={onMode} />}
        <ModelPicker
          models={models}
          value={model ?? defaultModel}
          onChange={chooseModel}
          onLoad={onLoadModel === undefined ? undefined : modelLoad.start}
          onUnload={onUnloadModel === undefined ? undefined : modelUnload.start}
          unloading={modelUnload.loading}
          confirmFor={modelUnload.confirmFor}
          onConfirmShown={modelUnload.clearConfirm}
          loading={modelLoad.loading}
        />
      </div>
      {(modelLoad.problem ?? modelUnload.problem) !== null && (
        <p class="composer-note" role="alert">
          {modelLoad.problem ?? modelUnload.problem}
        </p>
      )}
      <p class="composer-note">Runs on your Mac.</p>
    </div>
  )
}
