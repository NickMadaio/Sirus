#!/usr/bin/env node
// Measures how fast SIRUS feels, through the real server path the desktop app uses:
// POST /api/sessions/:id/turns, with the turn's events read off GET /api/stream (SSE).
//
//   node packages/runtime/scripts/measure-latency.mjs --model qwen3.5:4b-q4_K_M --ctx 16384 \
//     [--runs 1] [--label baseline] [--only hi|long|tool] [--orchestrator]
//
// Needs `pnpm build` first. It only talks to a model that is ALREADY loaded at exactly --ctx
// (checked against /api/ps before every run) and it refuses any /api/chat request that would
// change the loaded context or touch keep_alive 0. It loads, pulls and unloads nothing, and
// uses a throw-away data folder and home, never the real ones.
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chatProblem, originAllowed } from './measure-guard.mjs'

// Fixed on purpose: the server is told to use exactly this (OLLAMA_HOST), and any request to
// another origin is refused, so no environment setting can send the run somewhere unchecked.
const OLLAMA = 'http://127.0.0.1:11434'
/** Origins a request may go to; the server's own loopback port is added once it is listening. */
const allowedOrigins = new Set([new URL(OLLAMA).origin])
const here = dirname(fileURLToPath(import.meta.url))
const serverRun = pathToFileURL(join(here, '../../../apps/server/dist/run.js')).href

function parseArgs(argv) {
  const out = { model: '', ctx: 0, runs: 1, label: 'run', only: undefined, orchestrator: false }
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]]
    if (flag === '--orchestrator') {
      out.orchestrator = true
      i -= 1
      continue
    }
    if (flag === '--model') out.model = value
    else if (flag === '--ctx') out.ctx = Number(value)
    else if (flag === '--runs') out.runs = Number(value)
    else if (flag === '--label') out.label = value
    else if (flag === '--only') out.only = value
    else throw new Error(`Unknown option ${flag}`)
  }
  if (out.model === '' || !(out.ctx > 0)) throw new Error('--model and --ctx are required')
  return out
}

const PROMPTS = [
  { id: 'hi', text: 'Say hi in five words.' },
  { id: 'long', text: 'In two short paragraphs, explain why the sky is blue.' },
  {
    id: 'tool',
    text: 'What time is it right now? Use your clock tool, then tell me in one sentence.',
  },
]

async function assertLoaded(model, ctx) {
  const ps = await (await realFetch(`${OLLAMA}/api/ps`)).json()
  const hit = ps.models.find((m) => m.name === model)
  if (hit === undefined) throw new Error(`${model} is not loaded; refusing to run`)
  if (hit.context_length !== ctx) {
    throw new Error(`${model} is loaded at ${hit.context_length}, not ${ctx}; refusing to run`)
  }
}

const realFetch = globalThis.fetch
const wire = []

/** Seconds until the loaded model would expire on its own, from /api/ps (fresh each time). */
async function remainingSeconds(model) {
  const ps = await (await realFetch(`${OLLAMA}/api/ps`)).json()
  const hit = ps.models.find((m) => m.name === model)
  if (hit === undefined) throw new Error(`${model} is no longer loaded; refusing to run`)
  return Math.max(0, (Date.parse(hit.expires_at) - Date.now()) / 1000)
}

/** Logs every call to Ollama and refuses anything that could disturb the loaded model. */
function guardedFetch(model, ctx) {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!originAllowed(url, allowedOrigins)) throw new Error(`refused a request to ${url}`)
    if (new URL(url).origin !== new URL(OLLAMA).origin) return realFetch(input, init)
    const path = new URL(url).pathname
    const started = performance.now()
    if (path === '/api/chat') {
      const body = JSON.parse(String(init?.body ?? '{}'))
      const problem = chatProblem(body, {
        model,
        ctx,
        remainingSeconds: await remainingSeconds(model),
      })
      if (problem !== undefined) throw new Error(`refused /api/chat: ${problem}`)
      wire.push({
        path,
        at: started,
        bytes: String(init?.body ?? '').length,
        tools: body.tools?.length ?? 0,
      })
    } else if (['/api/ps', '/api/tags', '/api/show', '/api/version'].includes(path)) {
      wire.push({ path, at: started })
    } else {
      throw new Error(`refused call to ${path}`)
    }
    const entry = wire.at(-1)
    const response = await realFetch(input, init)
    entry.headersMs = performance.now() - started
    return response
  }
}

async function* sseFrames(response) {
  const decoder = new TextDecoder()
  let buffer = ''
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true })
    let index
    while ((index = buffer.indexOf('\n\n')) >= 0) {
      const frame = buffer.slice(0, index)
      buffer = buffer.slice(index + 2)
      const type = /^event: (.+)$/m.exec(frame)?.[1]
      const data = /^data: (.+)$/m.exec(frame)?.[1]
      if (type !== undefined && data !== undefined) yield { type, data: JSON.parse(data) }
    }
  }
}

async function oneTurn(base, token, options, prompt) {
  const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  const session = await (
    await realFetch(`${base}/api/sessions`, { method: 'POST', headers: auth, body: '{}' })
  ).json()
  const stream = await realFetch(`${base}/api/stream?token=${encodeURIComponent(token)}`)
  const marks = { deltas: 0, deltaChars: 0, events: 0 }
  const wireStart = wire.length
  const t0 = performance.now()
  const reader = (async () => {
    for await (const frame of sseFrames(stream)) {
      if (frame.type !== 'turn' || frame.data.sessionId !== session.id) continue
      const event = frame.data.event
      const at = performance.now() - t0
      marks.events += 1
      marks.firstEvent ??= at
      if (event.type === 'answer.delta') {
        marks.firstDelta ??= at
        marks.deltas += 1
        marks.deltaChars += event.text.length
      }
      if (event.type === 'tool.call') marks.toolCall ??= at
      if (event.type === 'tool.result') marks.toolResult ??= at
      if (event.type === 'final') {
        marks.final = at
        marks.promptTokens = event.result.stats.promptTokens
        marks.evalTokens = event.result.stats.evalTokens
        marks.steps = event.result.stats.steps
        marks.answer = event.result.summary
      }
      if (event.type === 'turn.state' && ['done', 'failed', 'cancelled'].includes(event.state)) {
        marks.end = at
        return
      }
    }
  })()
  const body = {
    text: prompt.text,
    model: options.model,
    numCtx: options.ctx,
    ...(options.orchestrator ? { orchestrator: true } : {}),
  }
  const started = await realFetch(`${base}/api/sessions/${session.id}/turns`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify(body),
  })
  marks.postMs = performance.now() - t0
  if (!started.ok) throw new Error(`start turn failed: ${started.status} ${await started.text()}`)
  await reader
  await stream.body.cancel().catch(() => undefined)
  const calls = wire.slice(wireStart)
  const chats = calls.filter((c) => c.path === '/api/chat')
  return {
    prompt: prompt.id,
    ttftMs: Math.round(marks.firstDelta ?? marks.final),
    firstEventMs: Math.round(marks.firstEvent ?? 0),
    firstChatRequestMs: chats[0] === undefined ? null : Math.round(chats[0].at - t0),
    toolCallMs: marks.toolCall === undefined ? null : Math.round(marks.toolCall),
    toolResultMs: marks.toolResult === undefined ? null : Math.round(marks.toolResult),
    totalMs: Math.round(marks.end ?? marks.final),
    promptTokens: marks.promptTokens,
    evalTokens: marks.evalTokens,
    steps: marks.steps,
    deltas: marks.deltas,
    chatRequests: chats.length,
    chatBytes: chats.map((c) => c.bytes),
    sideCalls: calls.filter((c) => c.path !== '/api/chat').map((c) => c.path),
    calls: calls.map((c) => `${c.path}@${Math.round(c.at - t0)}+${Math.round(c.headersMs ?? -1)}`),
    answer: String(marks.answer ?? '').slice(0, 80),
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  await assertLoaded(options.model, options.ctx)
  const root = await mkdtemp(join(tmpdir(), 'sirus-measure-'))
  const home = join(root, 'home')
  const dataDir = join(root, 'data')
  await mkdir(join(home, 'SIRUS Workspace'), { recursive: true })
  await mkdir(dataDir, { recursive: true })
  await writeFile(join(home, 'SIRUS Workspace', 'notes.md'), '# Notes\nbuy milk\n')
  globalThis.fetch = guardedFetch(options.model, options.ctx)
  const { startServer } = await import(serverRun)
  const running = await startServer({
    args: { port: 0, dataDir, devOrigins: [] },
    env: { ...process.env, SIRUS_HOME: dataDir, OLLAMA_HOST: OLLAMA },
    version: '0.0.0',
    logger: { error: (message) => process.stderr.write(`server: ${message}\n`) },
    home,
  })
  const base = `http://127.0.0.1:${String(running.port)}`
  allowedOrigins.add(new URL(base).origin)
  const results = []
  try {
    for (let run = 0; run < options.runs; run += 1) {
      for (const prompt of PROMPTS.filter(
        (p) => options.only === undefined || p.id === options.only,
      )) {
        await assertLoaded(options.model, options.ctx)
        const result = await oneTurn(base, running.token, options, prompt)
        results.push({ label: options.label, run, ...result })
        process.stdout.write(`${JSON.stringify(results.at(-1))}\n`)
      }
    }
  } finally {
    await running.stop()
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

main().catch((error) => {
  process.stderr.write(
    `measure-latency: ${error instanceof Error ? error.message : String(error)}\n`,
  )
  process.exit(1)
})
