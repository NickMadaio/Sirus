/** An in-memory `SirusCore` for server tests: no model, no disk. Tests only. */
import { SirusError, type PullProgress, type SystemMemory, type TurnEvent } from '@sirus/contracts'
import type {
  AnswerResult,
  ProjectRecord,
  ProjectWithCount,
  CoreEvent,
  Health,
  ModelsReport,
  SessionSummary,
  SirusCore,
  SkillListing,
  StartedTurn,
  StartTurnOptions,
} from '@sirus/runtime'

const NOW = '2026-12-09T10:00:00.000Z'

export interface FakeCall {
  readonly method:
    | 'startTurn'
    | 'answer'
    | 'cancel'
    | 'steer'
    | 'unloadModel'
    | 'loadModel'
    | 'pullModel'
    | 'createSkill'
  readonly args: readonly unknown[]
}

export interface FakeCore extends SirusCore {
  calls(): readonly FakeCall[]
  /** Push any core event to subscribers. */
  emit(event: CoreEvent): void
  /** End a running turn the way a real one does: a terminal state, then an idle session. */
  finish(turnId: string): void
  setAnswerResult(result: AnswerResult): void
  setHealth(health: Health): void
  setModels(report: ModelsReport): void
  /** The skills `core.skills.list` returns. */
  setSkills(list: readonly SkillListing[]): void
  /** Make the next unloads fail with this (the core refusing); `undefined` lets them through. */
  setUnloadError(error: Error | undefined): void
  /** What `memoryStatus` returns. */
  setMemory(memory: SystemMemory): void
  /** Make the next loads fail with this (for example a `WontFitError`); `undefined` lets them through. */
  setLoadError(error: Error | undefined): void
  /** The progress `pullModel` yields, or the error it throws after them. */
  setPull(steps: readonly (PullProgress | Error)[]): void
  subscriberCount(): number
  /** How many times the Screen Recording prompt was asked for. */
  screenRequestCount(): number
  /** Which permissions the Grant button asked macOS for, in order. */
  permissionRequests(): readonly string[]
  permissionResets(): number
  /** What the helper reports for each permission (both off until set). */
  setPermissionGrants(grants: { accessibility: boolean; screenRecording: boolean }): void
  closed(): boolean
}

interface Slot {
  readonly session: SessionSummary
  readonly events: readonly TurnEvent[]
  readonly seq: number
}

const FAKE_HOME = '/home/tester'
const GENERAL: ProjectRecord = {
  id: 'general',
  name: 'General',
  folder: `${FAKE_HOME}/SIRUS/General`,
  kind: 'general',
  createdAt: NOW,
}

const lastSegment = (path: string): string => path.split('/').filter(Boolean).pop() ?? path

export function createFakeCore(): FakeCore {
  let screenRequests = 0
  let permissionRequests: readonly string[] = []
  let permissionResets = 0
  let permissionGrants = { accessibility: false, screenRecording: false }
  let slots: ReadonlyMap<string, Slot> = new Map()
  let turns: ReadonlyMap<string, { sessionId: string; done: () => void }> = new Map()
  let listeners: readonly ((event: CoreEvent) => void)[] = []
  let calls: readonly FakeCall[] = []
  let skills: readonly SkillListing[] = []
  let counter = 0
  let answerResult: AnswerResult = { accepted: true }
  let health: Health = {
    ok: true,
    runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434', reachable: true },
  }
  let models: ModelsReport = { models: [], errors: [] }
  let unloadError: Error | undefined
  let loadError: Error | undefined
  let pullSteps: readonly (PullProgress | Error)[] = []
  let memory: SystemMemory = {
    totalBytes: 16 * 1024 ** 3,
    availableBytes: 8 * 1024 ** 3,
    gpuBudgetBytes: 10 * 1024 ** 3,
    marginBytes: 1.5 * 1024 ** 3,
    sirusBytes: 0,
    otherBytes: 0,
    loaded: [],
  }
  let isClosed = false
  let records: readonly ProjectRecord[] = []

  const emit = (event: CoreEvent): void => {
    for (const listener of listeners) listener(event)
  }
  const note = (type: FakeCall['method'], ...args: unknown[]): void => {
    calls = [...calls, { method: type, args }]
  }
  const put = (slot: Slot): void => {
    slots = new Map([...slots, [slot.session.id, slot]])
  }
  const slotOf = (id: string): Slot => {
    const slot = slots.get(id)
    if (slot === undefined) throw new SirusError('validation', `No session "${id}".`)
    return slot
  }
  const push = (sessionId: string, turnId: string, build: (seq: number) => TurnEvent): void => {
    const slot = slotOf(sessionId)
    const event = build(slot.seq)
    put({ ...slot, events: [...slot.events, event], seq: slot.seq + 1 })
    emit({ type: 'turn', sessionId, event })
  }
  const setState = (id: string, change: Partial<SessionSummary>): SessionSummary => {
    const slot = slotOf(id)
    const session = { ...slot.session, ...change }
    put({ ...slot, session })
    return session
  }
  const countOf = (id: string): number =>
    [...slots.values()].filter((slot) => slot.session.projectId === id).length
  const listProjects = (): readonly ProjectWithCount[] => {
    const known = new Set([GENERAL.id, ...records.map((r) => r.id)])
    // Names only chats use stand in for old projects, working in General.
    const legacy = [...new Set([...slots.values()].map((slot) => slot.session.projectId))]
      .filter((id) => !known.has(id))
      .map((id): ProjectRecord => ({ ...GENERAL, id, name: id, kind: 'folder' }))
    return [GENERAL, ...records, ...legacy].map((r) => ({ ...r, sessionCount: countOf(r.id) }))
  }
  const projectOf = (id: string): ProjectWithCount => {
    const found = listProjects().find((p) => p.id === id)
    if (found === undefined) throw new SirusError('validation', `No project "${id}".`)
    return found
  }
  const projects: SirusCore['projects'] = {
    list: () => Promise.resolve(listProjects()),
    create: (input) => {
      if (input.mode === 'select' && !input.folder.startsWith('/')) {
        return Promise.reject(new SirusError('validation', 'The folder must be a full path.'))
      }
      counter += 1
      const folder =
        input.mode === 'select'
          ? input.folder
          : `${input.parent ?? `${FAKE_HOME}/SIRUS`}/${input.name}`
      const record: ProjectRecord = {
        id: `proj_${String(counter)}`,
        name: input.name ?? lastSegment(folder),
        folder,
        kind: 'folder',
        createdAt: NOW,
      }
      records = [...records, record]
      emit({ type: 'project', project: projectOf(record.id) })
      return Promise.resolve(projectOf(record.id))
    },
    rename: (id, name) => {
      if (!records.some((r) => r.id === id)) {
        return Promise.reject(new SirusError('validation', `No project "${id}".`))
      }
      records = records.map((r) => (r.id === id ? { ...r, name } : r))
      emit({ type: 'project', project: projectOf(id) })
      return Promise.resolve(projectOf(id))
    },
    remove: (id) => {
      if (id === GENERAL.id) {
        return Promise.reject(new SirusError('validation', 'General cannot be removed.'))
      }
      if (!records.some((r) => r.id === id)) {
        return Promise.reject(new SirusError('validation', `No project "${id}".`))
      }
      records = records.filter((r) => r.id !== id)
      for (const slot of slots.values()) {
        if (slot.session.projectId === id) setState(slot.session.id, { projectId: GENERAL.id })
      }
      emit({ type: 'project.removed', projectId: id })
      return Promise.resolve()
    },
  }
  const requireTurn = (turnId: string): { sessionId: string; done: () => void } => {
    const turn = turns.get(turnId)
    if (turn === undefined) throw new SirusError('validation', `No running turn "${turnId}".`)
    return turn
  }
  const finish = (turnId: string): void => {
    const turn = requireTurn(turnId)
    push(turn.sessionId, turnId, (seq) => ({
      turnId,
      seq,
      ts: NOW,
      type: 'turn.state',
      state: 'done',
    }))
    turns = new Map([...turns].filter(([id]) => id !== turnId))
    const session: SessionSummary = { ...slotOf(turn.sessionId).session, state: 'idle' }
    delete (session as { activeTurnId?: string }).activeTurnId
    put({ ...slotOf(turn.sessionId), session })
    emit({ type: 'session', session })
    turn.done()
  }

  return {
    screenRequestCount: () => screenRequests,
    permissionRequests: () => permissionRequests,
    permissionResets: () => permissionResets,
    setPermissionGrants: (grants) => {
      permissionGrants = grants
    },
    projects,
    skills: {
      list: () => Promise.resolve({ globalDir: `${FAKE_HOME}/SIRUS/Skills`, skills }),
      create: (input) => {
        if (skills.some((skill) => skill.name === input.name)) {
          return Promise.reject(
            new SirusError('validation', `A skill named "${input.name}" already exists.`, {
              details: { conflict: true },
            }),
          )
        }
        const made: SkillListing = {
          name: input.name,
          description: input.description,
          source: 'global',
          folder: `${FAKE_HOME}/SIRUS/Skills/${input.name}`,
          enabled: true,
          trusted: true,
        }
        skills = [...skills, made]
        calls = [...calls, { method: 'createSkill', args: [input] }]
        return Promise.resolve(made)
      },
    },
    sessions: {
      create: (input) => {
        counter += 1
        const session: SessionSummary = {
          id: `s${String(counter)}`,
          title: input?.title ?? 'New chat',
          projectId: input?.projectId ?? 'general',
          createdAt: NOW,
          updatedAt: NOW,
          turnIds: [],
          state: 'idle',
        }
        put({ session, events: [], seq: 0 })
        return Promise.resolve(session)
      },
      list: (projectId) =>
        Promise.resolve(
          [...slots.values()]
            .map((slot) => slot.session)
            .filter((session) => projectId === undefined || session.projectId === projectId),
        ),
      get: (id) => {
        const slot = slots.get(id)
        return slot === undefined
          ? Promise.reject(new SirusError('validation', `No session "${id}".`))
          : Promise.resolve({ session: slot.session, events: slot.events })
      },
      delete: (id) => {
        const slot = slots.get(id)
        if (slot === undefined) {
          return Promise.reject(new SirusError('validation', `No session "${id}".`))
        }
        if (slot.session.state !== 'idle') {
          return Promise.reject(
            new SirusError('validation', 'This chat is still running.', {
              details: { conflict: true },
            }),
          )
        }
        slots = new Map([...slots].filter(([key]) => key !== id))
        return Promise.resolve()
      },
      update: (id, patch) => Promise.resolve(setState(id, patch)),
      listProjects: () => Promise.resolve(listProjects()),
    },
    startTurn(sessionId: string, options: StartTurnOptions) {
      note('startTurn', sessionId, options)
      const slot = slotOf(sessionId)
      if (slot.session.state !== 'idle') {
        return Promise.reject(
          new SirusError('validation', 'This session already has a turn running.', {
            details: { conflict: true },
          }),
        )
      }
      counter += 1
      const turnId = `t${String(counter)}`
      let finishTurn: () => void = () => undefined
      const done = new Promise<undefined>((resolve) => {
        finishTurn = () => {
          resolve(undefined)
        }
      })
      turns = new Map([...turns, [turnId, { sessionId, done: finishTurn }]])
      const session = setState(sessionId, { state: 'working', activeTurnId: turnId })
      const model = { provider: 'fake', name: options.model ?? 'fake-model' }
      setImmediate(() => {
        emit({ type: 'session', session })
        push(sessionId, turnId, (seq) => ({
          turnId,
          seq,
          ts: NOW,
          type: 'turn.started',
          mode: 'chat',
          model,
          text: options.text,
        }))
        push(sessionId, turnId, (seq) => ({
          turnId,
          seq,
          ts: NOW,
          type: 'progress.note',
          text: 'Thinking it over',
        }))
      })
      const started: StartedTurn = {
        turnId,
        sessionId,
        model,
        numCtx: options.numCtx ?? 4096,
        callMode: 'native',
        skill: 'chat',
        orchestrator: options.orchestrator === true,
        routing: { role: 'small', reason: 'a short message', source: 'table' },
        measured: true,
        notice: undefined,
        events: (async function* (): AsyncGenerator<TurnEvent> {
          await Promise.resolve()
          yield* []
        })(),
        done,
      }
      return Promise.resolve(started)
    },
    answer: (turnId, payload) => {
      note('answer', turnId, payload)
      return Promise.resolve(answerResult)
    },
    pendingAsk: () => undefined,
    cancel: (turnId) => {
      requireTurn(turnId)
      note('cancel', turnId)
      finish(turnId)
    },
    steer: (turnId, text) => {
      requireTurn(turnId)
      note('steer', turnId, text)
    },
    undo: () => Promise.reject(new SirusError('unsupported', 'No undo in the fake core.')),
    models: () => Promise.resolve(models),
    unloadModel: (name, options) => {
      note('unloadModel', ...(options === undefined ? [name] : [name, options]))
      return unloadError === undefined ? Promise.resolve() : Promise.reject(unloadError)
    },
    memoryStatus: () => Promise.resolve(memory),
    loadModel: (model, numCtx) => {
      note('loadModel', model, numCtx)
      return loadError === undefined
        ? Promise.resolve({ model, numCtx: numCtx ?? 8192, status: 'loaded' as const })
        : Promise.reject(loadError)
    },
    decisionStatus: () => ({ kind: 'idle' as const }),
    warmDecisionModel: () => Promise.resolve({ kind: 'idle' as const }),
    pullModel: (name) => {
      note('pullModel', name)
      return (async function* () {
        await Promise.resolve()
        for (const step of pullSteps) {
          if (step instanceof Error) throw step
          yield step
        }
      })()
    },
    health: () => Promise.resolve(health),
    screenAccess: () => Promise.resolve({ status: 'not_granted' as const }),
    requestScreenAccess: () => {
      screenRequests += 1
      return Promise.resolve({ status: 'not_granted' as const })
    },
    computerPermissions: () =>
      Promise.resolve({
        status: 'checked' as const,
        accessibility: permissionGrants.accessibility,
        screenRecording: permissionGrants.screenRecording,
      }),
    requestComputerPermission: (kind) => {
      permissionRequests = [...permissionRequests, kind]
      return Promise.resolve({
        status: 'checked' as const,
        accessibility: permissionGrants.accessibility,
        screenRecording: permissionGrants.screenRecording,
      })
    },
    resetComputerPermissions: () => {
      permissionResets += 1
      return Promise.resolve({
        status: 'checked' as const,
        accessibility: permissionGrants.accessibility,
        screenRecording: permissionGrants.screenRecording,
      })
    },
    subscribe: (listener) => {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((entry) => entry !== listener)
      }
    },
    close: () => {
      isClosed = true
      return Promise.resolve()
    },
    calls: () => calls,
    emit,
    finish,
    setAnswerResult: (result) => {
      answerResult = result
    },
    setSkills: (next) => {
      skills = next
    },
    setHealth: (next) => {
      health = next
    },
    setModels: (next) => {
      models = next
    },
    setUnloadError: (error) => {
      unloadError = error
    },
    setMemory: (next) => {
      memory = next
    },
    setLoadError: (error) => {
      loadError = error
    },
    setPull: (steps) => {
      pullSteps = steps
    },
    subscriberCount: () => listeners.length,
    closed: () => isClosed,
  }
}
