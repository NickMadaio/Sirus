/** An in-memory `SirusCore` whose turns run a script: no model, no disk. Tests only. */
import {
  SirusError,
  toIsoTimestamp,
  type ApprovalRequest,
  type TurnEvent,
  type TurnEventPayload,
} from '@sirus/contracts'
import {
  AnswerPayloadSchema,
  type AnswerResult,
  type CoreEvent,
  type SessionSummary,
  type SirusCore,
  type StartTurnOptions,
  type StartedTurn,
} from '@sirus/runtime'

import {
  quick,
  summaryOf,
  verdictFor,
  type Parked,
  type Script,
  type ScriptedCore,
  type ScriptedCoreOptions,
  type Slot,
  type TurnHandle,
} from './scripted-parts.js'

export type { Script, ScriptedCore, ScriptedCoreOptions, TurnHandle } from './scripted-parts.js'

const START = Date.parse('2026-12-09T10:00:00.000Z')

export function createScriptedCore(options: ScriptedCoreOptions = {}): ScriptedCore {
  let slots: ReadonlyMap<string, Slot> = new Map()
  let parked: ReadonlyMap<string, Parked> = new Map()
  let controllers: ReadonlyMap<string, AbortController> = new Map()
  let gates: ReadonlyMap<string, () => void> = new Map()
  let listeners: readonly ((event: CoreEvent) => void)[] = []
  let answers: readonly unknown[] = []
  let counter = 0
  let isClosed = false

  const tell = (event: CoreEvent): void => {
    for (const listener of listeners) listener(event)
  }
  const slotOf = (id: string): Slot => {
    const slot = slots.get(id)
    if (slot === undefined) throw new SirusError('validation', `No session "${id}".`)
    return slot
  }
  const put = (slot: Slot): void => {
    slots = new Map([...slots, [slot.session.id, slot]])
  }
  const setSession = (id: string, change: Partial<SessionSummary>): void => {
    const slot = slotOf(id)
    const session = { ...slot.session, ...change }
    put({ ...slot, session })
    tell({ type: 'session', session })
  }
  const park = (turnId: string, value: Parked | undefined): void => {
    const next = new Map(parked)
    if (value === undefined) next.delete(turnId)
    else next.set(turnId, value)
    parked = next
  }

  const FOLDER = '/home/tester/SIRUS/General'
  const projects: SirusCore['projects'] = {
    list: () => {
      const names = [
        ...new Set(['general', ...[...slots.values()].map((s) => s.session.projectId)]),
      ]
      return Promise.resolve(
        names.map((name) => ({
          id: name,
          name: name === 'general' ? 'General' : name,
          folder: FOLDER,
          kind: name === 'general' ? ('general' as const) : ('folder' as const),
          createdAt: toIsoTimestamp(START),
          sessionCount: [...slots.values()].filter((s) => s.session.projectId === name).length,
        })),
      )
    },
    create: () =>
      Promise.reject(new SirusError('unsupported', 'The scripted core has no folders.')),
    rename: () =>
      Promise.reject(new SirusError('unsupported', 'The scripted core has no folders.')),
    remove: () =>
      Promise.reject(new SirusError('unsupported', 'The scripted core has no folders.')),
  }

  const sessions: SirusCore['sessions'] = {
    create: (input) => {
      counter += 1
      const stamp = toIsoTimestamp(START + counter * 1000)
      const session: SessionSummary = {
        id: `s${String(counter)}`,
        title: input?.title ?? 'New chat',
        projectId: input?.projectId ?? 'general',
        createdAt: stamp,
        updatedAt: stamp,
        turnIds: [],
        state: 'idle',
      }
      put({ session, events: [] })
      return Promise.resolve(session)
    },
    list: (projectId) =>
      Promise.resolve(
        [...slots.values()]
          .map((slot) => slot.session)
          .filter((session) => projectId === undefined || session.projectId === projectId)
          .reverse(),
      ),
    get: (id) => {
      const slot = slots.get(id)
      return slot === undefined
        ? Promise.reject(new SirusError('validation', `No session "${id}".`))
        : Promise.resolve({ session: slot.session, events: slot.events })
    },
    update: (id, patch) => {
      setSession(id, patch)
      return Promise.resolve(slotOf(id).session)
    },
    delete: (id) => {
      if (!slots.has(id)) return Promise.reject(new SirusError('validation', `No session "${id}".`))
      slots = new Map([...slots].filter(([key]) => key !== id))
      return Promise.resolve()
    },
    listProjects: () => projects.list(),
  }

  function handleFor(
    turnId: string,
    sessionId: string,
    text: string,
    opts: StartTurnOptions,
    signal: AbortSignal,
    publish: (event: TurnEvent) => void,
  ): TurnHandle {
    let seq = 0
    const emit = (payload: TurnEventPayload): void => {
      const stamp = toIsoTimestamp(START + 60_000 + counter * 1000 + seq)
      publish({ ...payload, turnId, seq, ts: stamp })
      seq += 1
    }
    const aborted = (): SirusError => new SirusError('cancelled', 'Cancelled')
    const wait = (
      register: (resolve: (value: readonly string[]) => void) => void,
    ): Promise<readonly string[]> =>
      new Promise((resolve, reject) => {
        if (signal.aborted) {
          reject(aborted())
          return
        }
        signal.addEventListener(
          'abort',
          () => {
            park(turnId, undefined)
            reject(aborted())
          },
          { once: true },
        )
        register(resolve)
      })
    return {
      turnId,
      sessionId,
      text,
      options: opts,
      signal,
      emit,
      note: (note) => {
        emit({ type: 'progress.note', text: note })
      },
      approve: async (request) => {
        emit({ type: 'approval.request', request })
        const approved = await wait((resolve) => {
          park(turnId, { request: { kind: 'approval', request }, settle: resolve })
        })
        emit({ type: 'approval.verdict', verdict: verdictFor(request, approved) })
        return approved
      },
      gate: async (name) => {
        await wait((resolve) => {
          gates = new Map([
            ...gates,
            [
              name,
              () => {
                resolve([])
              },
            ],
          ])
        })
      },
    }
  }

  async function runTurn(turn: TurnHandle, script: Script, sessionId: string): Promise<void> {
    const { emit, turnId } = turn
    emit({
      type: 'turn.started',
      mode: 'work',
      model: { provider: 'fake', name: turn.options.model ?? 'fake-model' },
      text: turn.text,
    })
    let state: 'done' | 'cancelled' | 'failed' = 'done'
    let summary = ''
    try {
      summary = await script(turn)
    } catch (error) {
      state = turn.signal.aborted ? 'cancelled' : 'failed'
      if (state === 'failed') {
        emit({
          type: 'error',
          error: { code: 'internal', message: String(error), retryable: false },
          recoverable: false,
        })
      }
    }
    emit({
      type: 'final',
      result: {
        summary: state === 'cancelled' ? 'Cancelled.' : summary,
        ending: state === 'done' ? 'answered' : state === 'cancelled' ? 'cancelled' : 'failed',
        ...summaryOf(1),
      },
    })
    emit({ type: 'turn.state', state })
    park(turnId, undefined)
    controllers = new Map([...controllers].filter(([id]) => id !== turnId))
    const slot = slotOf(sessionId)
    const idle = Object.fromEntries(
      Object.entries(slot.session).filter(([key]) => key !== 'activeTurnId'),
    ) as SessionSummary
    setSession(sessionId, { ...idle, state: 'idle', turnIds: [...slot.session.turnIds, turnId] })
  }

  function startTurn(sessionId: string, opts: StartTurnOptions): Promise<StartedTurn> {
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
    const controller = new AbortController()
    controllers = new Map([...controllers, [turnId, controller]])
    setSession(sessionId, { state: 'working', activeTurnId: turnId })
    const log: TurnEvent[] = []
    let wake: () => void = () => undefined
    const publish = (event: TurnEvent): void => {
      log.push(event)
      const current = slotOf(sessionId)
      put({ ...current, events: [...current.events, event] })
      tell({ type: 'turn', sessionId, event })
      wake()
    }
    const turn = handleFor(turnId, sessionId, opts.text, opts, controller.signal, publish)
    const script = (options.script ?? ((): Script => quick))(opts.text, opts)
    const done = new Promise<undefined>((resolve) => {
      setImmediate(() => {
        void runTurn(turn, script, sessionId).then(() => {
          resolve(undefined)
        })
      })
    })
    const events = (async function* (): AsyncGenerator<TurnEvent> {
      let index = 0
      for (;;) {
        const event = log[index]
        if (event !== undefined) {
          index += 1
          yield event
          if (event.type === 'turn.state') return
        } else {
          await new Promise<void>((resolve) => {
            wake = resolve
          })
        }
      }
    })()
    return Promise.resolve({
      turnId,
      sessionId,
      model: { provider: 'fake', name: opts.model ?? 'fake-model' },
      numCtx: opts.numCtx ?? 4096,
      callMode: 'native',
      skill: 'chat',
      orchestrator: false,
      routing: { role: 'small', reason: 'a short message', source: 'table' },
      measured: true,
      notice: undefined,
      events,
      done,
    })
  }

  function answerApproval(
    turnId: string,
    entry: Parked,
    payload: ReturnType<typeof AnswerPayloadSchema.parse>,
  ): AnswerResult {
    if (entry.request.kind !== 'approval' || payload.kind !== 'approval') {
      throw new SirusError('validation', 'The turn is waiting on a question, not an approval.')
    }
    const { request } = entry.request
    if (payload.decision !== undefined) {
      const approved =
        payload.decision === 'approve_all'
          ? request.items.map((i) => i.id)
          : payload.decision === 'partial'
            ? (payload.itemIds ?? [])
            : []
      resolveWith(turnId, entry, request, approved)
      return { accepted: true }
    }
    const approved = (options.readText ?? ((): readonly string[] => []))(
      payload.text ?? '',
      request,
    )
    const askId = `${request.id}.confirm`
    park(turnId, { ...entry, confirming: { askId, approved } })
    return {
      accepted: false,
      reason: 'confirm',
      confirmation: {
        askId,
        question: {
          id: askId,
          prompt: `I read your reply as: approve ${approved.join(', ')}. Is that right?`,
          choices: [
            { id: 'yes', label: 'Yes' },
            { id: 'no', label: 'No' },
          ],
        },
      },
    }
  }

  function resolveWith(
    turnId: string,
    entry: Parked,
    request: ApprovalRequest,
    approved: readonly string[],
  ): void {
    const known = new Set(request.items.map((item) => item.id))
    const stray = approved.filter((id) => !known.has(id))
    if (stray.length > 0)
      throw new SirusError('validation', `The answer names unknown items: ${stray.join(', ')}`)
    park(turnId, undefined)
    entry.settle(approved)
  }

  return {
    sessions,
    projects,
    skills: {
      list: () => Promise.resolve({ globalDir: '/h/SIRUS/Skills', skills: [] }),
      create: () => Promise.reject(new SirusError('unsupported', 'Not in this fake core.')),
    },
    startTurn,
    answer: (turnId, raw) => {
      answers = [...answers, raw]
      const payload = AnswerPayloadSchema.parse(raw)
      const entry = parked.get(turnId)
      if (entry === undefined)
        return Promise.reject(
          new SirusError('validation', 'That turn is not waiting for an answer.'),
        )
      try {
        if (entry.confirming?.askId === payload.askId && payload.kind === 'question') {
          if (entry.request.kind !== 'approval')
            throw new SirusError('validation', 'Nothing to confirm.')
          if (payload.choice !== 'yes') {
            park(turnId, { request: entry.request, settle: entry.settle })
            return Promise.resolve({
              accepted: false,
              reason: 'declined',
              message: 'Nothing was approved.',
            })
          }
          resolveWith(turnId, entry, entry.request.request, entry.confirming.approved)
          return Promise.resolve({ accepted: true })
        }
        return Promise.resolve(answerApproval(turnId, entry, payload))
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)))
      }
    },
    pendingAsk: (turnId) => parked.get(turnId)?.request,
    cancel: (turnId) => {
      const controller = controllers.get(turnId)
      if (controller === undefined)
        throw new SirusError('validation', `No running turn "${turnId}".`)
      controller.abort()
    },
    steer: (turnId, text) => {
      if (!controllers.has(turnId))
        throw new SirusError('validation', `No running turn "${turnId}".`)
      answers = [...answers, `steer:${text}`]
    },
    undo: () => Promise.reject(new SirusError('unsupported', 'No undo in the scripted core.')),
    models: () => Promise.resolve({ models: [], errors: [] }),
    unloadModel: () =>
      Promise.reject(new SirusError('unsupported', 'No unload in the scripted core.')),
    memoryStatus: () =>
      Promise.reject(new SirusError('unsupported', 'No memory view in the scripted core.')),
    loadModel: () => Promise.reject(new SirusError('unsupported', 'No load in the scripted core.')),
    decisionStatus: () => ({ kind: 'idle' as const }),
    warmDecisionModel: () => Promise.resolve({ kind: 'idle' as const }),
    pullModel: () => {
      throw new SirusError('unsupported', 'No pull in the scripted core.')
    },
    screenAccess: () => Promise.resolve({ status: 'unavailable' as const }),
    requestScreenAccess: () => Promise.resolve({ status: 'unavailable' as const }),
    computerPermissions: () => Promise.resolve({ status: 'unavailable' as const, reason: 'off' }),
    requestComputerPermission: () =>
      Promise.resolve({ status: 'unavailable' as const, reason: 'off' }),
    resetComputerPermissions: () =>
      Promise.resolve({ status: 'unavailable' as const, reason: 'off' }),
    health: () =>
      Promise.resolve({
        ok: true,
        runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434', reachable: true },
      }),
    subscribe: (listener) => {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((entry) => entry !== listener)
      }
    },
    close: () => {
      isClosed = true
      for (const controller of controllers.values()) controller.abort()
      return Promise.resolve()
    },
    release: (name) => {
      gates.get(name)?.()
    },
    answersSeen: () => answers,
    closed: () => isClosed,
  }
}
