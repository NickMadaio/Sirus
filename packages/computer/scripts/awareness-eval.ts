/**
 * Live eval for screen awareness (M9 acceptance 3). Not part of the build or the unit tests.
 *
 *   pnpm --filter @sirus/computer build && node packages/computer/scripts/awareness-eval.ts
 *
 * It sends each fixture screen to an already-loaded Ollama model (one request at a time, at the
 * loaded context, never unloading anything) and writes a markdown report (path set by SIRUS_EVAL_REPORT).
 * Settings come from the environment: SIRUS_EVAL_MODEL, SIRUS_EVAL_NUM_CTX, SIRUS_EVAL_KEEP_ALIVE,
 * SIRUS_EVAL_HOST, SIRUS_EVAL_REPORT.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import {
  buildRelevancePrompt,
  createAwarenessMemory,
  evaluateAgreement,
  processScreen,
  type Candidate,
  type TaskContext,
} from '../dist/awareness/index.js'
import { DEFAULT_DENY_LIST } from '../dist/deny-list.js'
import { FIXTURE_TASK, SCREENS } from '../dist/__fixtures__/screens.js'

const HOST = process.env['SIRUS_EVAL_HOST'] ?? 'http://127.0.0.1:11434'
const MODEL = process.env['SIRUS_EVAL_MODEL'] ?? 'qwen3.5:4b-q4_K_M'
const NUM_CTX = Number(process.env['SIRUS_EVAL_NUM_CTX'] ?? '16384')
/** Optional override; by default it is derived from the loaded model's own expiry. */
const KEEP_ALIVE_OVERRIDE = process.env['SIRUS_EVAL_KEEP_ALIVE']
/** Expiries this far out mean "kept loaded forever" (keep_alive -1). */
const FOREVER_MS = 365 * 24 * 3600 * 1000
const REPORT = process.env['SIRUS_EVAL_REPORT'] ?? 'awareness-eval-report.md'
const BAR = 0.85

const FORMAT = {
  type: 'object',
  properties: {
    score: { type: 'integer', enum: [0, 1, 2, 3] },
    reason: { type: 'string' },
  },
  required: ['score', 'reason'],
}

interface Row {
  readonly id: string
  readonly expected: number
  readonly actual: number
  readonly status: string
  readonly reason: string
  readonly ms: number
}

interface PsModel {
  readonly name: string
  readonly context_length: number
  readonly expires_at: string
}

async function loadedModels(): Promise<readonly PsModel[]> {
  const body = (await (await fetch(`${HOST}/api/ps`)).json()) as { models?: PsModel[] }
  return body.models ?? []
}

/**
 * The eval never loads a model and never shortens a loaded model's lifetime (the same rule as
 * keepAliveFor in packages/models): keep_alive is the time the model has left, or -1 if it is
 * kept forever. A model that isn't loaded, or is loaded at another context, stops the run.
 */
async function resolveKeepAlive(): Promise<string | number> {
  const model = (await loadedModels()).find((m) => m.name === MODEL)
  if (model === undefined) throw new Error(`${MODEL} is not loaded; the eval never loads models`)
  if (model.context_length !== NUM_CTX) {
    throw new Error(
      `${MODEL} is loaded at ${model.context_length}, not ${NUM_CTX}; a mismatch reloads it`,
    )
  }
  if (KEEP_ALIVE_OVERRIDE !== undefined) return KEEP_ALIVE_OVERRIDE
  const left = Date.parse(model.expires_at) - Date.now()
  if (!Number.isFinite(left) || left > FOREVER_MS) return -1
  return `${Math.max(60, Math.ceil(left / 1000) + 60)}s`
}

let keepAlive: string | number = -1

async function ask(task: TaskContext, candidate: Candidate): Promise<string> {
  const prompt = buildRelevancePrompt(task, candidate)
  const response = await fetch(`${HOST}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      stream: false,
      think: false,
      format: FORMAT,
      keep_alive: keepAlive,
      options: { num_ctx: NUM_CTX, temperature: 0 },
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
      ],
    }),
  })
  if (!response.ok) throw new Error(`Ollama answered ${response.status}`)
  const body = (await response.json()) as { message?: { content?: string } }
  return body.message?.content ?? ''
}

async function runOne(fixture: (typeof SCREENS)[number]): Promise<Row> {
  let reply = ''
  const started = performance.now()
  const outcome = await processScreen(fixture.screen, FIXTURE_TASK, {
    denyList: DEFAULT_DENY_LIST,
    memory: createAwarenessMemory(),
    clock: { now: () => Date.now() },
    scorer: async (task, candidate) => {
      reply = await ask(task, candidate)
      return reply
    },
  })
  const ms = Math.round(performance.now() - started)
  const base = { id: fixture.id, expected: fixture.expected, ms }
  if (outcome.status === 'kept') {
    return { ...base, actual: outcome.item.score, status: 'kept', reason: outcome.item.reason }
  }
  if (outcome.status === 'dropped') {
    const score = reply.includes('"score"') ? (/"score"\s*:\s*(\d)/.exec(reply)?.[1] ?? '0') : '0'
    return { ...base, actual: Number(score), status: 'dropped', reason: outcome.reason }
  }
  const reason = 'reason' in outcome ? outcome.reason : outcome.status
  return { ...base, actual: 0, status: outcome.status, reason }
}

async function psSummary(): Promise<string> {
  return (await loadedModels())
    .map((m) => `${m.name} ctx=${m.context_length} expires=${m.expires_at}`)
    .join('\n')
}

function render(rows: readonly Row[], report: ReturnType<typeof evaluateAgreement>, ps: string[]) {
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`
  const total = rows.reduce((sum, r) => sum + r.ms, 0)
  const lines = [
    '# M9 screen awareness: live eval',
    '',
    `- Date: ${new Date().toISOString()}`,
    `- Model: ${MODEL}, num_ctx ${NUM_CTX}, think false, temperature 0, structured JSON output`,
    `- Keep/drop agreement: ${pct(report.keepDropAgreement)} (bar ${pct(BAR)}): ${
      report.keepDropAgreement >= BAR ? 'PASS' : 'FAIL'
    }`,
    `- Exact score agreement: ${pct(report.exactAgreement)}`,
    `- Time: ${total} ms total, ${Math.round(total / rows.length)} ms per screen`,
    '',
    '| Screen | Expected | Actual | Status | ms | Reason |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (r) =>
        `| ${r.id} | ${r.expected} | ${r.actual} | ${r.status} | ${r.ms} | ${r.reason.replaceAll('|', '/')} |`,
    ),
    '',
    `Keep/drop disagreements: ${
      report.disagreements
        .map((d) => `${d.id} (expected ${d.expected}, got ${d.actual})`)
        .join('; ') || 'none'
    }`,
    '',
    '## Ollama /api/ps',
    '',
    'Before:',
    '```',
    ps[0] ?? '',
    '```',
    'After:',
    '```',
    ps[1] ?? '',
    '```',
    '',
  ]
  return lines.join('\n')
}

async function main(): Promise<void> {
  keepAlive = await resolveKeepAlive()
  const before = await psSummary()
  const rows: Row[] = []
  for (const fixture of SCREENS) {
    const row = await runOne(fixture)
    rows.push(row)
    process.stdout.write(
      `${row.id.padEnd(20)} expected ${row.expected} actual ${row.actual} ${row.status.padEnd(8)} ${String(row.ms).padStart(6)} ms  ${row.reason}\n`,
    )
  }
  const report = evaluateAgreement(
    rows.map((r) => ({ id: r.id, expected: r.expected })),
    Object.fromEntries(rows.map((r) => [r.id, r.actual])),
  )
  const after = await psSummary()
  await mkdir(dirname(REPORT), { recursive: true })
  await writeFile(REPORT, render(rows, report, [before, after]))
  process.stdout.write(
    `\nkeep/drop agreement ${(report.keepDropAgreement * 100).toFixed(1)}% (bar 85%), exact ${(report.exactAgreement * 100).toFixed(1)}%\n`,
  )
  process.stdout.write(`before:\n${before}\nafter:\n${after}\nreport: ${REPORT}\n`)
}

main().catch((error: unknown) => {
  process.stderr.write(`eval failed: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
