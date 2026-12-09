// Read-only smoke run (never ocr or capture: those can raise a screen-recording prompt) of the helper over stdio. Never sends clicks, keys, launches or clipboard writes.
// Usage: node scripts/smoke.mjs [path-to-binary]   (set SIRUS_HELPER_NO_DISCLAIM=1 to stay under the parent's grants)
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { performance } from 'node:perf_hooks'

const here = dirname(fileURLToPath(import.meta.url))
const bin = process.argv[2] ?? join(here, '../build/SIRUS Helper.app/Contents/MacOS/sirus-helper')
const READ_ONLY = new Set([
  'ping',
  'frontmost',
  'window_title',
  'permissions',
  'snapshot',
  'clipboard_get',
  'ocr',
  'capture',
])

const child = spawn(bin, [], { stdio: ['pipe', 'pipe', 'inherit'] })
const pending = new Map()
let nextId = 1
createInterface({ input: child.stdout }).on('line', (line) => {
  const msg = JSON.parse(line)
  pending.get(msg.id)?.(msg)
  pending.delete(msg.id)
})

function call(method, params = {}) {
  if (!READ_ONLY.has(method)) throw new Error(`smoke script refuses non-read-only method ${method}`)
  const id = nextId++
  const start = performance.now()
  return new Promise((resolve) => {
    pending.set(id, (msg) => resolve({ ...msg, ms: Math.round(performance.now() - start) }))
    child.stdin.write(JSON.stringify({ id, method, params }) + '\n')
  })
}

const summary = (r) => {
  if (r.error) return JSON.stringify(r.error)
  const x = r.result
  if (x.nodes)
    return `pid ${x.pid}, ${x.nodeCount} nodes, ${x.actionable} actionable, visited ${x.visited}, truncated ${x.truncated}, elapsed ${x.elapsedMs} ms`
  if (x.pngBase64) return `png ${x.width}x${x.height}, ${x.pngBase64.length} b64 chars`
  if (x.boxes) return `${x.boxes.length} boxes`
  if ('text' in x) return x.text === null ? 'null' : `${x.text.length} chars`
  return JSON.stringify(x)
}

const plan = [
  ['ping', {}],
  ['frontmost', {}],
  ['permissions', {}],
  ['window_title', {}],
  ['snapshot', { maxNodes: 100, pid: (await call('frontmost')).result.pid }],
  ['clipboard_get', {}],
  ['snapshot', { maxNodes: 0 }],
  ['ping', { x: 1 }],
].filter(Boolean)
const extra = (process.env.SMOKE_METHODS ?? '').split(',').filter(Boolean)
for (const m of extra)
  plan.push([
    m,
    m === 'capture'
      ? { region: [0, 0, 300, 200] }
      : m === 'ocr'
        ? { region: [0, 0, 300, 100] }
        : {},
  ])

const t0 = performance.now()
for (const [method, params] of plan) {
  const r = await call(method, params)
  process.stdout.write(`${method.padEnd(14)} ${String(r.ms).padStart(5)} ms  ${summary(r)}\n`)
}
process.stdout.write(`total ${Math.round(performance.now() - t0)} ms\n`)
child.stdin.end()
