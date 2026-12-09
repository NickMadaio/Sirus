import {
  SirusError,
  TIER_DEFAULTS,
  type ChatMessage,
  type LoadedModel,
  type ModelInfo,
  type ModelProfile,
  type TurnEnding,
} from '@sirus/contracts'
import { createProfileStore } from '@sirus/models'
import { createJsonlTraceSink } from '@sirus/trace'
import { CliFailure, EXIT_INTERRUPTED, EXIT_REFUSED, parseCliInput } from '../cli-failure.js'
import { createDefaultProfile } from '../default-profile.js'
import { createInterruptGuard, type InterruptGuard } from '../interrupt.js'
import { checkLoadSafety } from '../load-guard.js'
import { ChatOptionsSchema } from '../options.js'
import { createStyle } from '../render/style.js'
import { createTerminalAsk } from '../terminal-ask.js'
import { runChatTurn, type ChatSession } from './chat-turn.js'
import { explainRuntimeError, findModel, type CommandContext } from './context.js'

type ChatOptions = ReturnType<typeof ChatOptionsSchema.parse>

const EXIT_WORDS = new Set(['/exit', '/quit'])

interface Target {
  readonly info: ModelInfo
  readonly hit: LoadedModel | undefined
  readonly roster: readonly ModelInfo[]
  readonly loaded: readonly LoadedModel[]
}

async function chooseModel(ctx: CommandContext, wanted: string | undefined): Promise<Target> {
  const [roster, loaded] = await Promise.all([
    ctx.provider.listModels(),
    ctx.provider.loadedModels(),
  ])
  const resident = ctx.runtime.kind === 'ollama' ? loaded : []
  const only = resident.length === 1 ? resident[0] : undefined
  const name = wanted ?? only?.name
  if (name === undefined) {
    throw new CliFailure(
      'Say which model to use with --model <name>. Run "sirus models" to see what is installed.',
    )
  }
  const info = findModel(roster, name)
  return { info, hit: resident.find((model) => model.name === info.name), roster, loaded: resident }
}

async function loadProfile(
  ctx: CommandContext,
  info: ModelInfo,
): Promise<{ readonly profile: ModelProfile; readonly measured: boolean }> {
  const stored = await createProfileStore(ctx.dirs.profiles).readFresh({
    digest: info.digest,
    runtimeId: ctx.provider.id,
    model: info.name,
  })
  if (stored !== undefined) return { profile: stored, measured: true }
  const profile = createDefaultProfile({
    info,
    runtimeId: ctx.provider.id,
    runtimeKind: ctx.provider.kind,
    probedAtMs: ctx.env.clock.now(),
  })
  return { profile, measured: false }
}

function pickNumCtx(options: ChatOptions, target: Target, profile: ModelProfile): number {
  return (
    options.numCtx ??
    target.hit?.contextLength ??
    Math.min(profile.recommendedNumCtx, TIER_DEFAULTS[profile.tier].numCtx)
  )
}

function guardLoad(ctx: CommandContext, target: Target, numCtx: number, yes: boolean): void {
  if (ctx.provider.kind !== 'ollama') return
  const safety = checkLoadSafety({
    info: target.info,
    numCtx,
    loaded: target.loaded,
    roster: target.roster,
    totalMemBytes: ctx.env.totalMemBytes,
    yes,
  })
  if (!safety.proceed) throw new CliFailure(safety.refusal, EXIT_REFUSED)
  if (safety.notice !== undefined) ctx.io.stdout(`${safety.notice}\n`)
}

function exitCodeFor(ending: TurnEnding | undefined, guard: InterruptGuard): number {
  if (guard.exitRequested || ending === 'cancelled') return EXIT_INTERRUPTED
  return ending === undefined || ending === 'answered' ? 0 : 1
}

async function repl(session: ChatSession, banner: string): Promise<void> {
  const { ctx, guard } = session
  const style = createStyle(ctx.color)
  ctx.io.stdout(`${banner}\n`)
  let history: readonly ChatMessage[] = []
  while (!guard.exitRequested) {
    guard.beginPrompt()
    ctx.io.stdout(style.bold('› '))
    const line = await readLine(session)
    const text = line?.trim()
    if (text === undefined || EXIT_WORDS.has(text)) break
    if (text === '') continue
    const outcome = await runChatTurn(session, history, text)
    history = outcome.history
  }
  ctx.io.stdout('\n')
}

async function readLine(session: ChatSession): Promise<string | undefined> {
  try {
    return await session.ctx.env.lines.read(session.guard.exitSignal)
  } catch (error) {
    if (error instanceof SirusError && error.code === 'cancelled') return undefined
    throw error
  }
}

function describe(profile: ModelProfile, measured: boolean, mode: string | undefined): string {
  if (mode !== undefined) return `call mode ${mode} (chosen with --mode)`
  return measured
    ? `call mode ${profile.callMode} (from its profile)`
    : `call mode ${profile.callMode} (default: this model has not been probed)`
}

/** `sirus chat`: one turn with a prompt, or a multi-turn session reading stdin. */
export async function chatCommand(
  ctx: CommandContext,
  prompt: string | undefined,
  rawOptions: unknown,
): Promise<number> {
  const options = parseCliInput(ChatOptionsSchema, rawOptions, 'chat options')
  const style = createStyle(ctx.color)
  const guard = createInterruptGuard()
  const unsubscribe = ctx.env.interrupts.subscribe(() => {
    const action = guard.interrupt()
    if (action === 'cancel-turn') ctx.io.stderr('\nCancelling… (press Ctrl+C again to exit)\n')
    if (action === 'hint') ctx.io.stderr('\n(press Ctrl+C again to exit)\n')
  })
  const sink = createJsonlTraceSink({ dir: ctx.dirs.traces, clock: ctx.env.clock })
  try {
    const target = await chooseModel(ctx, options.model)
    const { profile, measured } = await loadProfile(ctx, target.info)
    const numCtx = pickNumCtx(options, target, profile)
    guardLoad(ctx, target, numCtx, options.yes)
    const session: ChatSession = {
      ctx,
      model: { provider: ctx.provider.id, name: target.info.name },
      profile,
      numCtx,
      callMode: options.mode,
      trace: sink,
      guard,
      ask: createTerminalAsk({ write: ctx.io.stdout, lines: ctx.env.lines, color: ctx.color }),
      tools: ctx.env.createTools(ctx.env.clock),
    }
    const note = `${target.info.name} · context ${String(numCtx)} · ${describe(profile, measured, options.mode)} · demo tools only`
    ctx.io.stdout(`${style.dim(note)}\n`)
    if (prompt !== undefined) {
      const outcome = await runChatTurn(session, [], prompt)
      return exitCodeFor(outcome.ending, guard)
    }
    await repl(session, style.dim('Type /exit to quit. Ctrl+C cancels a turn.'))
    return exitCodeFor(undefined, guard)
  } catch (error) {
    return explainRuntimeError(error, ctx.runtime)
  } finally {
    unsubscribe()
    ctx.env.lines.close()
    await sink.close().catch(() => undefined)
  }
}
