import { ask, type ProbeContext } from '../chat-outcome.js'
import { pickTools } from '../fake-tools.js'
import { filler, NEEDLE_CODE } from '../haystack.js'
import { result, round, system, user } from './helpers.js'

/** Provisional (R1 section 6): context sizes to try, in tokens. */
export const CONTEXT_STEPS = [8192, 16384, 32768, 65536] as const
/** The largest share of `numCtx` a prompt may fill. Leaves room for the reply and tool schema. */
export const MAX_FILL = 0.95
/** Provisional (R1 section 6): a step that takes longer than this counts as not useful. */
export const SLOW_STEP_MS = 60_000

const CALIBRATION_CHARS = 4000
const OVERHEAD_TOKENS = 300
const FALLBACK_CHARS_PER_TOKEN = 3.5
const SAFETY = 0.97
const MIN_TARGET = 1024

/** Prompt sizes to try: the standard steps up to 90% of `numCtx`, then one near the top. Never above `numCtx`. */
export function contextTargets(numCtx: number): readonly number[] {
  const steps = CONTEXT_STEPS.filter((n) => n <= numCtx * 0.9)
  const top = Math.floor(numCtx * MAX_FILL)
  return [...new Set([...steps, top])].filter((n) => n >= MIN_TARGET).sort((a, b) => a - b)
}

async function charsPerToken(ctx: ProbeContext): Promise<number> {
  const chars = Math.min(CALIBRATION_CHARS, Math.floor(ctx.numCtx * 1.5))
  const text = filler(chars, `t9-calibrate-${ctx.clock.now()}`)
  const out = await ask(ctx, { messages: [user(`${text}\n\nReply with OK.`)], think: false })
  const tokens = out.stats?.promptTokens ?? 0
  return tokens >= 100 ? text.length / tokens : FALLBACK_CHARS_PER_TOKEN
}

interface Row {
  readonly target: number
  readonly promptTokens: number
  readonly toolCallValid: boolean
  readonly sec: number
}

async function step(ctx: ProbeContext, target: number, ratio: number): Promise<Row> {
  const chars = Math.max(500, Math.floor((target - OVERHEAD_TOKENS) * ratio * SAFETY))
  const text = filler(chars, `t9-${target}-${ctx.clock.now()}`, 0.1)
  const out = await ask(ctx, {
    messages: [
      system('You are a careful assistant. Use tools when asked.'),
      user(
        `Here is a long log:\n<<<\n${text}\n>>>\nFind the vault access code in the log and open the vault by calling the open_vault tool with it.`,
      ),
    ],
    tools: pickTools('open_vault'),
    think: false,
  })
  const code = out.calls.find((c) => c.name === 'open_vault')?.arguments.code
  return {
    target,
    promptTokens: out.stats?.promptTokens ?? 0,
    toolCallValid: typeof code === 'string' && code.includes(NEEDLE_CODE),
    sec: round(out.elapsedMs / 1000, 1),
  }
}

function isUseful(row: Row, numCtx: number): boolean {
  return row.toolCallValid && row.sec * 1000 <= SLOW_STEP_MS && row.promptTokens <= numCtx
}

/**
 * T9: bury a code in a long log and ask for a tool call that needs it, at
 * growing sizes. Never fills more than the `numCtx` it was given. Stops at the
 * first failure or slow step; the largest good prompt is the model's useful context.
 */
export async function runT9(ctx: ProbeContext) {
  const targets = contextTargets(ctx.numCtx)
  if (targets.length === 0) {
    return result('T9', 'context stress', false, { rows: [], maxUsefulCtxTokens: 0 }, [
      'numCtx too small to test',
    ])
  }
  const ratio = await charsPerToken(ctx)
  const rows: Row[] = []
  for (const target of targets) {
    const row = await step(ctx, target, ratio)
    rows.push(row)
    if (!isUseful(row, ctx.numCtx)) break
  }
  const good = rows.filter((r) => isUseful(r, ctx.numCtx))
  const maxUseful = Math.max(0, ...good.map((r) => r.promptTokens))
  return result('T9', 'context stress', good.length > 0, {
    charsPerToken: round(ratio, 2),
    rows,
    maxUsefulCtxTokens: maxUseful,
  })
}
