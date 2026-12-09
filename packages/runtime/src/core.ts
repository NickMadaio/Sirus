import {
  SirusError,
  createToolRegistry,
  parseContract,
  toIsoTimestamp,
  type Ask,
  type AskRequest,
  type ModelRef,
  type TurnDeps,
  type TurnEvent,
  type TurnInput,
} from '@sirus/contracts'
import type { UndoResult } from '@sirus/tools'
import { createActiveTurns } from './active-turns.js'
import type { AnswerResult } from './answers.js'
import { assemble, type Assembly, type SirusCoreDeps } from './assemble.js'
import { SirusCoreConfigSchema, type SirusCoreConfig, type SirusCoreConfigInput } from './config.js'
import { createEventFeed } from './feed.js'
import { summarizeModels, type ModelsReport } from './models-summary.js'
import { createPendingAsks } from './pending-asks.js'
import { pumpTurn } from './pump.js'
import { createSessionStore, type SessionPatch, type SessionStore } from './session-store.js'
import { promptForSkill, resolveSkill, toolsForSkill } from './skills.js'
import { resolveTarget } from './target.js'
import {
  StartTurnOptionsSchema,
  type CoreEvent,
  type Health,
  type SessionSummary,
  type StartTurnOptions,
  type StartedTurn,
} from './turn-types.js'

export interface SirusCoreSessions {
  create(input?: { title?: string; projectId?: string }): Promise<SessionSummary>
  /** Newest first. */
  list(projectId?: string): Promise<readonly SessionSummary[]>
  /** The session and every event of every turn, in order. */
  get(id: string): Promise<{
    session: SessionSummary
    events: Awaited<ReturnType<SessionStore['get']>>['events']
  }>
  update(id: string, patch: SessionPatch): Promise<SessionSummary>
  listProjects(): ReturnType<SessionStore['listProjects']>
}

/** The one API the CLI and the HTTP server share. */
export interface SirusCore {
  readonly sessions: SirusCoreSessions
  /** Start a turn. Fails with `validation` if the session already has one running. */
  startTurn(sessionId: string, options: StartTurnOptions): Promise<StartedTurn>
  /**
   * Answer the card or question a turn is waiting on. Free text goes through the verdict parser;
   * a reading by a model comes back as `reason: 'confirm'` with a question to put to the user.
   */
  answer(turnId: string, payload: unknown): Promise<AnswerResult>
  /** The card or question a turn is waiting on, if any. */
  pendingAsk(turnId: string): AskRequest | undefined
  cancel(turnId: string): void
  /** Add a message the model sees at its next step. */
  steer(turnId: string, text: string): void
  /** Undo a turn's file changes; the most recent turn when none is named. */
  undo(turnId?: string): Promise<UndoResult>
  models(): Promise<ModelsReport>
  health(): Promise<Health>
  /** Hear every turn event and session change as it happens. Returns the unsubscribe. */
  subscribe(listener: (event: CoreEvent) => void): () => void
  /** Cancel running turns and flush the trace. */
  close(): Promise<void>
}

const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

/** A custom `Ask` is called a moment late, so a surface can draw the card before it prompts. */
function settled(ask: Ask): Ask {
  return async (request, signal) => {
    await tick()
    return ask(request, signal)
  }
}

function toSummary(
  record: Awaited<ReturnType<SessionStore['read']>>,
  running: { readonly state: SessionSummary['state']; readonly turnId: string } | undefined,
): SessionSummary {
  const rest = {
    id: record.id,
    title: record.title,
    projectId: record.projectId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    turnIds: record.turnIds,
  }
  return running === undefined
    ? { ...rest, state: 'idle' }
    : { ...rest, state: running.state, activeTurnId: running.turnId }
}

/** Assemble the core from config. Nothing runs and no file is written until it is used. */
export function createSirusCore(input: SirusCoreConfigInput, deps: SirusCoreDeps = {}): SirusCore {
  const config: SirusCoreConfig = parseContract(SirusCoreConfigSchema, input, 'SIRUS config')
  const assembly = assemble(config, deps)
  const store = createSessionStore({
    dir: assembly.dirs.sessions,
    clock: assembly.clock,
    idGen: assembly.idGen,
  })
  const active = createActiveTurns()
  const pending = createPendingAsks()
  let claimed: ReadonlySet<string> = new Set()
  let listeners: readonly ((event: CoreEvent) => void)[] = []

  const emit = (event: CoreEvent): void => {
    for (const listener of listeners) {
      try {
        listener(event)
      } catch {
        // A subscriber's failure never stops a turn.
      }
    }
  }
  const summaryOf = async (id: string): Promise<SessionSummary> => {
    const turn = active.bySession(id)
    const running = turn === undefined ? undefined : { state: turn.state, turnId: turn.turnId }
    return toSummary(await store.read(id), running)
  }
  const emitSession = (id: string): void => {
    void summaryOf(id).then(
      (session) => {
        emit({ type: 'session', session })
      },
      () => undefined,
    )
  }

  return {
    sessions: {
      create: async (options) => summaryOf((await store.create(options)).id),
      list: async (projectId) =>
        Promise.all((await store.list(projectId)).map((record) => summaryOf(record.id))),
      get: async (id) => ({ session: await summaryOf(id), events: (await store.get(id)).events }),
      update: async (id, patch) => {
        await store.update(id, patch)
        return summaryOf(id)
      },
      listProjects: () => store.listProjects(),
    },
    async startTurn(sessionId, rawOptions) {
      if (claimed.has(sessionId) || active.bySession(sessionId) !== undefined) {
        throw new SirusError('validation', 'This session already has a turn running.', {
          details: { conflict: true },
        })
      }
      claimed = new Set([...claimed, sessionId])
      const release = (): void => {
        claimed = new Set([...claimed].filter((id) => id !== sessionId))
      }
      try {
        return await begin(rawOptions, sessionId, release)
      } catch (error) {
        release()
        throw error
      }
    },
    answer: (turnId, payload) => pending.answer(turnId, payload, active.get(turnId)?.reader),
    pendingAsk: (turnId) => pending.pending(turnId),
    cancel(turnId) {
      const turn = active.get(turnId)
      if (turn === undefined) throw new SirusError('validation', `No running turn "${turnId}".`)
      turn.controller.abort()
    },
    steer(turnId, text) {
      if (active.get(turnId) === undefined) {
        throw new SirusError('validation', `No running turn "${turnId}".`)
      }
      const message = parseContract(StartTurnOptionsSchema.shape.text, text, 'steering text')
      active.enqueue(turnId, {
        type: 'message',
        turnId,
        ts: toIsoTimestamp(assembly.clock.now()),
        text: message,
      })
    },
    undo: (turnId) => assembly.checkpoints.undo(turnId),
    models: () => summarizeModels(assembly.provider, assembly.profiles),
    health: () => checkHealth(assembly, config),
    subscribe(listener) {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((entry) => entry !== listener)
      }
    },
    async close() {
      for (const id of claimed) active.bySession(id)?.controller.abort()
      await assembly.trace.close().catch(() => undefined)
    },
  }

  async function begin(
    rawOptions: StartTurnOptions,
    sessionId: string,
    release: () => void,
  ): Promise<StartedTurn> {
    const { ask: customAsk, signal: outer, ...rest } = rawOptions
    const options = parseContract(StartTurnOptionsSchema, rest, 'turn options')
    const session = await store.read(sessionId)
    const target = await resolveTarget({
      provider: assembly.provider,
      profiles: assembly.profiles,
      defaultModel: config.defaultModel,
      allowLoad: config.allowColdLoad,
      keepAliveSeconds: config.keepAliveSeconds,
      nowMs: assembly.clock.now(),
      totalMemBytes: assembly.totalMemBytes,
      model: options.model,
      numCtx: options.numCtx,
    })
    const skill = resolveSkill(options.skill, options.text)
    const turnId = assembly.idGen.next('turn')
    const model: ModelRef = { provider: assembly.provider.id, name: target.info.name }
    const callMode = options.callMode ?? target.profile.callMode
    const controller = new AbortController()
    const signal =
      outer === undefined ? controller.signal : AbortSignal.any([controller.signal, outer])
    const prompt = deps.tools === undefined ? promptForSkill(skill) : undefined
    const turnInput: TurnInput = {
      turnId,
      mode: skill === 'chat' ? 'chat' : 'work',
      projectId: session.projectId,
      cwd: config.workspaceRoots[0] ?? '/',
      model,
      history: session.history,
      text: options.text,
      ...(prompt === undefined ? {} : { systemPrompt: prompt }),
      options: {
        numCtx: target.numCtx,
        ...(target.keepAlive === undefined ? {} : { keepAlive: target.keepAlive }),
        ...(options.callMode === undefined ? {} : { callMode: options.callMode }),
      },
    }
    const turnDeps: TurnDeps = {
      provider: assembly.provider,
      tools:
        deps.tools === undefined
          ? toolsForSkill(skill, assembly.kit)
          : createToolRegistry(deps.tools),
      profile: target.profile,
      trace: assembly.trace,
      clock: assembly.clock,
      idGen: assembly.idGen,
      ask: customAsk === undefined ? pending.askFor(turnId) : settled(customAsk),
      signal,
      policy: assembly.policy,
      inbox: { drain: () => active.drain(turnId) },
    }
    active.add({
      turnId,
      sessionId,
      model,
      controller,
      reader: { provider: assembly.provider, model: model.name, numCtx: target.numCtx },
      state: 'working',
      inbox: [],
    })
    assembly.provenance.begin(turnId, options.text)
    const feed = createEventFeed<TurnEvent>()
    const done = pumpTurn({
      assembly,
      store,
      sessionId,
      input: turnInput,
      deps: turnDeps,
      skill,
      priorHistory: session.history,
      firstTurn: session.turnIds.length === 0,
      numCtx: target.numCtx,
      feed,
      publish: (event) => {
        active.observe(turnId, event)
        emit({ type: 'turn', sessionId, event })
      },
      release: () => {
        active.remove(turnId)
        assembly.provenance.end(turnId)
        release()
        emitSession(sessionId)
      },
    })
    emitSession(sessionId)
    return {
      turnId,
      sessionId,
      model,
      numCtx: target.numCtx,
      callMode,
      skill,
      measured: target.measured,
      notice: target.notice,
      events: feed.iterable,
      done,
    }
  }
}

async function checkHealth(assembly: Assembly, config: SirusCoreConfig): Promise<Health> {
  const reachable = await assembly.provider.loadedModels().then(
    () => true,
    () => false,
  )
  const { kind, baseUrl } = config.runtime
  return { ok: reachable, runtime: { kind, baseUrl, reachable } }
}
