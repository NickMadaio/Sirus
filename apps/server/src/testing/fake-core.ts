/** An in-memory `SirusCore` for server tests: no model, no disk. Tests only. */
import { SirusError, type TurnEvent } from '@sirus/contracts'
import type {
  AnswerResult,
  CoreEvent,
  Health,
  ModelsReport,
  SessionSummary,
  SirusCore,
  StartedTurn,
  StartTurnOptions,
} from '@sirus/runtime'

const NOW = '2026-12-09T10:00:00.000Z'

export interface FakeCall {
  readonly method: 'startTurn' | 'answer' | 'cancel' | 'steer' | 'unloadModel'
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
  /** Make the next unloads fail with this (the core refusing); `undefined` lets them through. */
  setUnloadError(error: Error | undefined): void
  subscriberCount(): number
  closed(): boolean
}

interface Slot {
  readonly session: SessionSummary
  readonly events: readonly TurnEvent[]
  readonly seq: number
}

export function createFakeCore(): FakeCore {
  let slots: ReadonlyMap<string, Slot> = new Map()
  let turns: ReadonlyMap<string, { sessionId: string; done: () => void }> = new Map()
  let listeners: readonly ((event: CoreEvent) => void)[] = []
  let calls: readonly FakeCall[] = []
  let counter = 0
  let answerResult: AnswerResult = { accepted: true }
  let health: Health = {
    ok: true,
    runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434', reachable: true },
  }
  let models: ModelsReport = { models: [], errors: [] }
  let unloadError: Error | undefined
  let isClosed = false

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
    sessions: {
      create: (input) => {
        counter += 1
        const session: SessionSummary = {
          id: `s${String(counter)}`,
          title: input?.title ?? 'New chat',
          projectId: input?.projectId ?? 'Inbox',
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
      listProjects: () => {
        const names = new Set([...slots.values()].map((slot) => slot.session.projectId))
        return Promise.resolve(
          [...names].map((name) => ({
            id: name,
            name,
            sessionCount: [...slots.values()].filter((s) => s.session.projectId === name).length,
          })),
        )
      },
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
    unloadModel: (name) => {
      note('unloadModel', name)
      return unloadError === undefined ? Promise.resolve() : Promise.reject(unloadError)
    },
    health: () => Promise.resolve(health),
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
    setHealth: (next) => {
      health = next
    },
    setModels: (next) => {
      models = next
    },
    setUnloadError: (error) => {
      unloadError = error
    },
    subscriberCount: () => listeners.length,
    closed: () => isClosed,
  }
}
