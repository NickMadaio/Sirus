import {
  AppApiError,
  type AnswerBody,
  type AppClient,
  type ModelSummary,
  type SessionDetail,
  type SessionSummary,
  type SessionState,
  type Settings,
  type StartTurnBody,
  type TurnEnvelope,
} from '@sirus/app-api'
import type { PermissionMode, TurnEvent, TurnEventPayload } from '@sirus/contracts'
import { sessionRunning } from '../state/selectors.js'
import { browserScript } from './browser-script.js'
import { createMockSearchKeys } from './mock-search-keys.js'
import { awarenessScript } from './awareness-script.js'
import { codeScript } from './code-script.js'
import { memoryScript } from './memory-script.js'
import { planScript } from './plan-script.js'
import { skillScript } from './skill-script.js'
import { researchScript } from './research-script.js'
import { GENERAL_ID, SEED_MODELS, SEED_SETTINGS } from './seed.js'
import { createMockProjects } from './mock-projects.js'
import { createMockBrain } from './mock-brain.js'
import { createMockPermissions } from './mock-permissions.js'
import { createMockBrowser } from './mock-browser.js'
import { createMockModels } from './mock-models.js'
import { createMockOrchestrator } from './mock-orchestrator.js'
import { createMockSearchTools } from './mock-search-tools.js'
import { createMockSkills } from './mock-skills.js'
import { createMockSetup, type MockSetupMode } from './mock-setup.js'
import type { AskReply, Script } from './script-kit.js'

export interface MockOptions {
  /** 1 plays at a natural pace; higher is faster; `Infinity` never waits (tests). */
  readonly speed?: number
  readonly now?: () => number
  /** Skip the pre-filled history (tests that want a clean slate). */
  readonly empty?: boolean
  /** How first-run setup starts. Default `done`, so the home view shows at once. */
  readonly setup?: MockSetupMode
}

interface MockSession {
  readonly summary: SessionSummary
  readonly events: readonly TurnEvent[]
}

interface RunningTurn {
  readonly sessionId: string
  readonly answer: ((reply: AskReply) => void) | null
  readonly cancelled: boolean
  readonly steers: readonly string[]
}

const CANCELLED_ENDING: readonly TurnEventPayload[] = [
  {
    type: 'final',
    result: {
      summary: 'Stopped at your request. Nothing further was changed.',
      artifactIds: [],
      sources: [],
      assumptions: [],
      couldNotDo: [],
      ending: 'cancelled',
      stats: { steps: 0, toolCalls: 0, repairs: 0, promptTokens: 0, evalTokens: 0, durationMs: 0 },
    },
  },
  { type: 'turn.state', state: 'cancelled' },
]

const CODE_HINT = /\b(code|fix|bug|test|refactor|function|compile|build)\b/i
const MEMORY_HINT = /\b(remember|memory)\b/i
const BROWSER_HINT = /\b(browser|browse|release notes|javascript)\b/i
const AWARE_HINT = /\b(my mac|battery|disk space|find (my )?files?)\b/i

export function pickScript(body: StartTurnBody, mode: PermissionMode = 'smart'): Script {
  if (mode === 'plan') return planScript
  if (body.userSkill !== undefined) return skillScript
  if (body.skill === 'code') return codeScript
  if (body.skill === 'research') return researchScript
  if (body.skill === undefined || body.skill === 'auto') {
    if (MEMORY_HINT.test(body.text)) return memoryScript
    if (AWARE_HINT.test(body.text)) return awarenessScript
    if (BROWSER_HINT.test(body.text)) return browserScript
  }
  return CODE_HINT.test(body.text) ? codeScript : researchScript
}

function stateAfter(payload: TurnEventPayload, current: SessionState): SessionState {
  if (payload.type === 'turn.state') return payload.state
  if (payload.type === 'question') return 'waiting_input'
  return current
}

function replyFrom(body: AnswerBody): AskReply {
  if (body.kind === 'question') {
    return {
      kind: 'question',
      ...(body.choice === undefined ? {} : { choice: body.choice }),
      ...(body.text === undefined ? {} : { text: body.text }),
    }
  }
  const text = body.text === undefined ? {} : { text: body.text }
  if (body.decision === 'approve_all') return { kind: 'approval', approvedIds: 'all', ...text }
  if (body.decision === 'deny_all') return { kind: 'approval', approvedIds: 'none', ...text }
  if (body.decision === 'partial')
    return { kind: 'approval', approvedIds: body.itemIds ?? [], ...text }
  // Free text such as "no, only these two": the mock approves the first two items.
  return { kind: 'approval', approvedIds: ['i1', 'i2'], ...text }
}

/** An in-memory core: same `AppClient` surface, scripted turns, no server. */
export function createMockCore(options: MockOptions = {}): AppClient {
  const speed = options.speed ?? 1
  const now = options.now ?? Date.now
  const sleep = (ms: number): Promise<void> =>
    speed === Infinity
      ? Promise.resolve()
      : new Promise((resolve) => setTimeout(resolve, ms / speed))

  let sessions: ReadonlyMap<string, MockSession> = new Map()
  let turns: ReadonlyMap<string, RunningTurn> = new Map()
  let settings: Settings = SEED_SETTINGS
  const mockBrowser = createMockBrowser(() => settings.browser?.enabled === true)
  const mockSearchTools = createMockSearchTools(() => settings.search.ddgs)
  /** What the real core does with a leading `/name`: the turn follows that skill. */
  const slashSkill = (body: StartTurnBody): string | undefined => {
    if (body.userSkill !== undefined) return body.userSkill
    const lead = /^\/([a-z0-9][a-z0-9-]*)(\s|$)/.exec(body.text)?.[1]
    const usable = mockSkills.list().skills.some((s) => s.name === lead && s.problems === undefined)
    return usable ? lead : undefined
  }
  const mockSkills = createMockSkills(
    () => settings.skills?.disabled ?? [],
    () => settings.skills?.trustedProjects ?? [],
  )
  let models: readonly ModelSummary[] = SEED_MODELS
  const mockModels = createMockModels(
    {
      get: () => models,
      set: (next) => {
        models = next
      },
    },
    now,
  )
  let counter = 0
  const turnListeners = new Set<(envelope: TurnEnvelope) => void>()
  const sessionListeners = new Set<(session: SessionSummary) => void>()

  const nextId = (prefix: string): string => {
    counter += 1
    return `${prefix}_${String(counter)}`
  }
  const iso = (offsetMs = 0): string => new Date(now() + offsetMs).toISOString()

  const putSession = (id: string, next: MockSession, notify: boolean): void => {
    sessions = new Map([...sessions, [id, next]])
    if (notify) for (const listener of sessionListeners) listener(next.summary)
  }
  const patchSummary = (
    id: string,
    patch: Partial<SessionSummary>,
    notify = true,
  ): SessionSummary => {
    const current = sessions.get(id)
    if (current === undefined) throw new AppApiError('not_found', `No session ${id}`, 404)
    const summary = { ...current.summary, ...patch, updatedAt: patch.updatedAt ?? iso() }
    putSession(id, { ...current, summary }, notify)
    return summary
  }
  const projects = createMockProjects({
    sessions: () => [...sessions.values()].map((s) => s.summary),
    nextId,
    moveToGeneral: (projectId) => {
      for (const { summary } of sessions.values()) {
        if (summary.projectId === projectId) patchSummary(summary.id, { projectId: GENERAL_ID })
      }
    },
  })
  const patchTurn = (turnId: string, patch: Partial<RunningTurn>): void => {
    const current = turns.get(turnId)
    if (current !== undefined) turns = new Map([...turns, [turnId, { ...current, ...patch }]])
  }
  const requireTurn = (turnId: string): RunningTurn => {
    const turn = turns.get(turnId)
    if (turn === undefined) throw new AppApiError('not_found', `No turn ${turnId}`, 404)
    return turn
  }

  async function play(
    script: Script,
    sessionId: string,
    turnId: string,
    body: StartTurnBody,
    offset: number,
    live: boolean,
    mode?: PermissionMode,
  ): Promise<void> {
    const session = sessions.get(sessionId)
    const permissionMode = mode ?? 'smart'
    const ctx = {
      turnId,
      permissionMode,
      text: body.text,
      model: body.model ?? settings.defaultModel ?? 'qwen3:32b',
      projectId: session?.summary.projectId ?? GENERAL_ID,
      ...(body.userSkill === undefined ? {} : { userSkill: body.userSkill }),
      pause: (ms: number) => (live ? sleep(ms) : Promise.resolve()),
      // Seeded history has no one to ask, so it approves everything.
      awaitAnswer: () =>
        live
          ? new Promise<AskReply>((resolve) => {
              patchTurn(turnId, { answer: resolve })
            })
          : Promise.resolve<AskReply>({ kind: 'approval', approvedIds: 'all' }),
      cancelled: () => turns.get(turnId)?.cancelled ?? false,
    }
    let seq = 0
    for await (const payload of script(ctx)) {
      const shown =
        payload.type === 'turn.started' && mode !== undefined
          ? { ...payload, permissionMode: mode }
          : payload
      const event = { turnId, seq, ts: iso(offset + seq * 1000), ...shown } as TurnEvent
      seq += 1
      record(sessionId, event, live)
      if (live) await sleep(120)
      if (ctx.cancelled()) {
        for (const payload of CANCELLED_ENDING) {
          record(sessionId, { turnId, seq, ts: iso(offset + seq * 1000), ...payload }, live)
          seq += 1
        }
        return
      }
    }
  }

  function record(sessionId: string, event: TurnEvent, live: boolean): void {
    const current = sessions.get(sessionId)
    if (current === undefined) return
    const note = event.type === 'progress.note' ? { lastNote: event.text } : {}
    const summary = {
      ...current.summary,
      ...note,
      state: stateAfter(event, current.summary.state),
      ...(live ? { updatedAt: event.ts } : {}),
    }
    putSession(sessionId, { summary, events: [...current.events, event] }, live)
    if (live) for (const listener of turnListeners) listener({ sessionId, event } as TurnEnvelope)
  }

  function seed(): Promise<void> {
    const pairs: readonly [string, string, string, Script, string][] = [
      [
        's_seed_1',
        'p_research',
        'Compare local embedding models',
        researchScript,
        'Compare local embedding models for my notes',
      ],
      ['s_seed_2', 'p_code', 'Fix the flaky retry test', codeScript, 'Fix the flaky retry test'],
    ]
    return Promise.all(
      pairs.map(async ([id, projectId, title, script, text], index) => {
        const updatedAt = iso(-(index + 1) * 3_600_000)
        putSession(
          id,
          { summary: { id, title, projectId, updatedAt, state: 'idle' }, events: [] },
          false,
        )
        const turnId = `turn_seed_${String(index)}`
        turns = new Map([
          ...turns,
          [turnId, { sessionId: id, answer: null, cancelled: false, steers: [] }],
        ])
        const seeded =
          script === researchScript ? { skill: 'research' as const } : { skill: 'code' as const }
        await play(script, id, turnId, { text, ...seeded }, -(index + 1) * 3_600_000, false)
        patchSummary(id, { updatedAt }, false)
      }),
    ).then(() => {
      putSession(
        's_seed_3',
        {
          summary: {
            id: 's_seed_3',
            title: 'Summarize the paper stack',
            projectId: GENERAL_ID,
            updatedAt: iso(-86_400_000),
            state: 'idle',
          },
          events: [],
        },
        false,
      )
    })
  }

  const ready =
    options.empty === true
      ? Promise.resolve().then(() => {
          putSession(
            's_empty',
            {
              summary: {
                id: 's_empty',
                title: 'New chat',
                projectId: GENERAL_ID,
                updatedAt: iso(),
                state: 'idle',
              },
              events: [],
            },
            false,
          )
        })
      : seed()

  const mockPermissions = createMockPermissions()
  const run = async <T>(work: () => T): Promise<T> => {
    await ready
    return work()
  }
  const sortedSessions = (): SessionSummary[] =>
    [...sessions.values()]
      .map((s) => s.summary)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))

  return {
    screenAccess: () => run(() => ({ status: 'allowed' as const })),
    requestScreenAccess: () => run(() => ({ status: 'allowed' as const })),
    computerPermissions: () => ready.then(() => mockPermissions.check()),
    requestComputerPermission: (kind) => ready.then(() => mockPermissions.request(kind)),
    resetComputerPermissions: () => ready.then(() => mockPermissions.check()),
    health: () =>
      run(() => ({
        ok: true,
        version: 'mock',
        runtime: { kind: 'ollama', url: settings.runtime.baseUrl, reachable: true },
      })),
    models: () => run(() => [...mockModels.withFit(models)]),
    ...mockModels.client,
    ...createMockOrchestrator({
      settings: () => settings,
      installed: (name) => models.some((model) => model.name === name),
    }),
    unloadModel: (name, confirmed) =>
      run(() => {
        const hit = models.find((model) => model.name === name)
        if (hit?.loaded === true && !hit.ownedBySirus && confirmed !== true) {
          throw new AppApiError(
            'needs_confirm',
            `Another app loaded ${name}. Confirm to unload it.`,
            409,
          )
        }
        if (hit?.loaded !== true) {
          throw new AppApiError('conflict', `${name} is not loaded.`, 409)
        }
        models = models.map((model) =>
          model.name === name ? { ...model, loaded: false, ownedBySirus: false } : model,
        )
        return { unloaded: true as const, model: name }
      }),
    projects: () => run(() => [...projects.list()]),
    createProject: (body) => run(() => projects.create(body)),
    renameProject: (id, name) => run(() => projects.rename(id, name)),
    removeProject: (id) =>
      run(() => {
        projects.remove(id)
      }),
    sessions: (project) =>
      run(() => sortedSessions().filter((s) => project === undefined || s.projectId === project)),
    createSession: (body = {}) =>
      run(() => {
        const id = nextId('s')
        const summary: SessionSummary = {
          id,
          title: body.title ?? 'New chat',
          projectId: body.projectId ?? GENERAL_ID,
          updatedAt: iso(),
          state: 'idle',
        }
        putSession(id, { summary, events: [] }, true)
        return summary
      }),
    session: (id) =>
      run(() => {
        const found = sessions.get(id)
        if (found === undefined) throw new AppApiError('not_found', `No session ${id}`, 404)
        return { session: found.summary, events: [...found.events] } as SessionDetail
      }),
    patchSession: (id, body) =>
      run(() =>
        patchSummary(id, {
          ...(body.title === undefined ? {} : { title: body.title }),
          ...(body.projectId === undefined ? {} : { projectId: body.projectId }),
          ...(body.mode === undefined ? {} : { mode: body.mode }),
        }),
      ),
    deleteSession: (id) =>
      run(() => {
        const found = sessions.get(id)
        if (found === undefined) throw new AppApiError('not_found', `No session ${id}`, 404)
        if (sessionRunning(found.summary.state)) {
          throw new AppApiError('conflict', 'This chat is still running. Stop it first.', 409)
        }
        sessions = new Map([...sessions].filter(([key]) => key !== id))
      }),
    startTurn: (sessionId, body) =>
      run(() => {
        const session = sessions.get(sessionId)
        if (session === undefined)
          throw new AppApiError('not_found', `No session ${sessionId}`, 404)
        if (sessionRunning(session.summary.state)) {
          throw new AppApiError('turn_running', 'A turn is already running in this chat', 409)
        }
        const turnId = nextId('turn')
        turns = new Map([
          ...turns,
          [turnId, { sessionId, answer: null, cancelled: false, steers: [] }],
        ])
        if (session.summary.title === 'New chat')
          patchSummary(sessionId, { title: body.text.slice(0, 48) }, false)
        const named = slashSkill(body)
        const resolved = named === undefined ? body : { ...body, userSkill: named }
        const mode = session.summary.mode ?? settings.permissions?.defaultMode ?? 'smart'
        void play(pickScript(resolved, mode), sessionId, turnId, resolved, 0, true, mode)
        return { turnId }
      }),
    answer: (turnId, body) =>
      run(() => {
        const turn = requireTurn(turnId)
        if (turn.answer === null)
          throw new AppApiError('no_pending_ask', 'Nothing is waiting for an answer', 409)
        const resolve = turn.answer
        patchTurn(turnId, { answer: null })
        resolve(replyFrom(body))
        return { accepted: true as const }
      }),
    cancel: (turnId) =>
      run(() => {
        const turn = requireTurn(turnId)
        patchTurn(turnId, { cancelled: true })
        turn.answer?.({ kind: 'approval', approvedIds: 'none' })
        return { accepted: true as const }
      }),
    steer: (turnId, text) =>
      run(() => {
        const turn = requireTurn(turnId)
        patchTurn(turnId, { steers: [...turn.steers, text] })
        return { accepted: true as const }
      }),
    setup: createMockSetup(options.setup ?? 'done', now, (name) =>
      models.some((model) => model.name === name),
    ),
    brain: createMockBrain(now),
    browser: mockBrowser.client,
    searchTools: mockSearchTools.client,
    searchKeys: createMockSearchKeys(),
    skills: (projectId) => run(() => mockSkills.list(projectId)),
    createSkill: (body) => run(() => mockSkills.create(body)),
    settings: () => run(() => settings),
    putSettings: (next) =>
      run(() => {
        settings = next
        return settings
      }),
    patchSettings: (patch) =>
      run(() => {
        settings = { ...settings, ...patch } as typeof settings
        return settings
      }),
    stream: (onEvent, onSession, handlers) => {
      turnListeners.add(onEvent)
      sessionListeners.add(onSession)
      const offChanged = projects.onChanged((project) => handlers?.onProjectChanged?.(project))
      const offRemoved = projects.onRemoved((id) => handlers?.onProjectRemoved?.(id))
      const offPull = mockModels.onPull((info) => handlers?.onPullStatus?.(info))
      const offBrowser = mockBrowser.onStatus((info) => handlers?.onBrowserStatus?.(info))
      const offSearchTools = mockSearchTools.onStatus((info) =>
        handlers?.onSearchToolsStatus?.(info),
      )
      queueMicrotask(() => handlers?.onStatus?.('open'))
      return () => {
        turnListeners.delete(onEvent)
        sessionListeners.delete(onSession)
        offChanged()
        offRemoved()
        offBrowser()
        offPull()
        offSearchTools()
        handlers?.onStatus?.('closed')
      }
    },
  }
}
