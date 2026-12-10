// Shared helpers for the hand-run Ollama scripts (bench-mac-builds, check-fast-picks).
// Not run in CI. The rules every script here keeps:
//   - never pull a model: only models already in `ollama list` are used;
//   - never touch a model that is already loaded (another app may own it, and a request with
//     other options would make Ollama reload it); such models are skipped;
//   - never load anything while a model the script did not load is resident: Ollama sizes the
//     context (and so the memory) at load time, so no estimate can promise it will not evict;
//   - unload only what the script itself loaded, on exit and on Ctrl+C;
//   - never send num_ctx or change Ollama's settings.
import process from 'node:process'

export const host = (process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434').replace(/\/+$/, '')

export const say = (text = '') => {
  process.stdout.write(`${text}\n`)
}

export async function api(path, body) {
  const response = await globalThis.fetch(`${host}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status} ${text.slice(0, 300)}`)
  return text === '' ? {} : JSON.parse(text)
}

export const installedModels = async () => (await api('/api/tags')).models ?? []
export const loadedModels = async () => (await api('/api/ps')).models ?? []

/** Parse `--name value` pairs and bare flags. */
export function parseArgs(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) out._.push(arg)
    else if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) out[arg.slice(2)] = true
    else {
      out[arg.slice(2)] = argv[i + 1]
      i += 1
    }
  }
  return out
}

/**
 * Tracks what this script loaded, so it unloads exactly that and nothing else.
 * `prepare(name)` says whether the model can be used now, and why not when it cannot.
 */
export function createLoadGuard() {
  const mine = new Set()
  const unloadMine = async () => {
    for (const name of mine) {
      await api('/api/generate', { model: name, keep_alive: 0 }).catch(() => undefined)
      mine.delete(name)
    }
  }
  process.once('SIGINT', () => {
    void unloadMine().finally(() => process.exit(130))
  })
  return {
    async prepare(name) {
      const installed = (await installedModels()).find((m) => m.name === name)
      if (installed === undefined)
        return { ok: false, why: `${name} is not installed (this script never downloads).` }
      const loaded = await loadedModels()
      if (loaded.some((m) => m.name === name))
        return {
          ok: false,
          why: `${name} is already loaded, maybe by another app. Run again when it is idle.`,
        }
      const others = loaded.filter((m) => !mine.has(m.name)).map((m) => m.name)
      if (others.length > 0)
        return {
          ok: false,
          why: `other models are loaded (${others.join(', ')}); loading ${name} could make Ollama unload them. Run this when nothing else is loaded.`,
        }
      mine.add(name)
      return { ok: true }
    },
    async release(name) {
      if (!mine.has(name)) return
      await api('/api/generate', { model: name, keep_alive: 0 }).catch(() => undefined)
      mine.delete(name)
    },
    unloadMine,
  }
}

/** The runner and context Ollama reports for a loaded model (`llamacpp`, `mlx`, ...). */
export async function runnerOf(name) {
  const found = (await loadedModels()).find((m) => m.name === name)
  return {
    runner: found?.runner ?? 'unknown',
    contextLength: found?.context_length,
    sizeVram: found?.size_vram,
    expiresAt: found?.expires_at,
  }
}

/** Tokens per second for decode and prefill from an Ollama response's counters. */
export function rates(response) {
  const per = (count, ns) => (count > 0 && ns > 0 ? count / (ns / 1e9) : 0)
  return {
    decode: per(response.eval_count ?? 0, response.eval_duration ?? 0),
    prefill: per(response.prompt_eval_count ?? 0, response.prompt_eval_duration ?? 0),
    tokens: response.eval_count ?? 0,
  }
}

export const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length === 0 ? 0 : (sorted[Math.floor((sorted.length - 1) / 2)] ?? 0)
}
