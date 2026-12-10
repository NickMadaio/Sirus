#!/usr/bin/env node
// Times tokens per second for two builds of a model you already have, for example the plain
// GGUF tag against a faster Mac (MLX) tag:
//
//   node scripts/bench-mac-builds.mjs --plain qwen3.5:9b --fast qwen3.5:9b-nvfp4 [--runs 3]
//
// Hand-run only, never in CI. It never downloads, skips a model that is already loaded, never
// loads anything while another model is resident (so nothing can be pushed out), and unloads only what it loaded. It sends
// no num_ctx, so each build runs at Ollama's own default.
import process from 'node:process'
import { createLoadGuard, median, parseArgs, rates, runnerOf, say, api } from './ollama-lab.mjs'

const PROMPT =
  'Explain, in about 250 words, how a bicycle gear system trades pedalling speed for force.'

async function bench(guard, name, runs) {
  const ready = await guard.prepare(name)
  if (!ready.ok) {
    say(`  skip: ${ready.why}`)
    return null
  }
  try {
    const request = { model: name, prompt: PROMPT, stream: false, think: false }
    await api('/api/generate', { ...request, options: { num_predict: 16 } }) // load and warm up
    const where = await runnerOf(name)
    const samples = []
    for (let i = 0; i < runs; i += 1) {
      const result = rates(
        await api('/api/generate', { ...request, options: { num_predict: 256 } }),
      )
      samples.push(result)
      say(
        `  run ${i + 1}: ${result.decode.toFixed(1)} tok/s decode, ${result.prefill.toFixed(0)} tok/s prefill`,
      )
    }
    return {
      name,
      runner: where.runner,
      decode: median(samples.map((s) => s.decode)),
      prefill: median(samples.map((s) => s.prefill)),
    }
  } finally {
    await guard.release(name)
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (typeof args.plain !== 'string' || typeof args.fast !== 'string') {
    say('Usage: node scripts/bench-mac-builds.mjs --plain <tag> --fast <tag> [--runs 3]')
    process.exitCode = 2
    return
  }
  const runs = Math.max(1, Number(args.runs ?? 3) || 3)
  const guard = createLoadGuard()
  const results = []
  try {
    for (const name of [args.plain, args.fast]) {
      say(`${name}`)
      results.push(await bench(guard, name, runs))
    }
  } finally {
    await guard.unloadMine()
  }
  const [plain, fast] = results
  say('')
  for (const r of results.filter((x) => x !== null))
    say(
      `${r.name}: ${r.decode.toFixed(1)} tok/s decode, ${r.prefill.toFixed(0)} tok/s prefill (runner: ${r.runner})`,
    )
  if (plain && fast && plain.decode > 0)
    say(`Speed-up: ${(fast.decode / plain.decode).toFixed(2)}x decode`)
}

main().catch((error) => {
  say(`bench failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
