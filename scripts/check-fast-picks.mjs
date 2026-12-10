#!/usr/bin/env node
// The live checks for the SIRUS picks that reading the library cannot settle. Run it on models
// you already have, plain and fast side by side:
//
//   node scripts/check-fast-picks.mjs qwen3.5:9b qwen3.5:9b-nvfp4
//
// For each model: what Ollama reports (capabilities, trained context), which runner it lands
// on (`mlx` or `llamacpp`: a silent fallback shows here), a native tool call in the format
// SIRUS's loop reads, thinking on and off, an image, and two requests at once.
// Hand-run only, never in CI. Same rules as the benchmark: no downloads, loaded models are
// skipped, nothing is loaded while another model is resident, only what this script
// loaded is unloaded, and no num_ctx is sent.
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { deflateSync } from 'node:zlib'
import { api, createLoadGuard, runnerOf, say } from './ollama-lab.mjs'

const WEATHER_TOOL = {
  type: 'function',
  function: {
    name: 'get_weather',
    description: 'Get the current weather for a city.',
    parameters: {
      type: 'object',
      properties: { city: { type: 'string', description: 'The city name' } },
      required: ['city'],
    },
  },
}

/** A small solid red PNG, built here so the script needs no image file. */
function redPng(size = 32) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (buf) => {
    let c = 0xffffffff
    for (const byte of buf) c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc(body))
    return Buffer.concat([length, body, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, Buffer.from([220, 20, 20]))])
  const pixels = Buffer.concat(Array.from({ length: size }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64')
}

const chat = (model, messages, extra = {}) =>
  api('/api/chat', { model, messages, stream: false, options: { num_predict: 512 }, ...extra })

async function toolCall(model) {
  const res = await chat(model, [{ role: 'user', content: 'What is the weather in Lisbon?' }], {
    tools: [WEATHER_TOOL],
    think: false,
  })
  const call = res.message?.tool_calls?.[0]?.function
  const ok = call?.name === 'get_weather' && typeof call.arguments?.city === 'string'
  return {
    ok,
    detail: ok ? `get_weather(${JSON.stringify(call.arguments)})` : 'no native tool call',
  }
}

async function thinking(model) {
  const on = await chat(model, [{ role: 'user', content: 'What is 17 * 23?' }], { think: true })
  const off = await chat(model, [{ role: 'user', content: 'What is 17 * 23?' }], { think: false })
  const onOk = (on.message?.thinking ?? '').length > 0
  const offOk =
    (off.message?.thinking ?? '').length === 0 && !/<think>/.test(off.message?.content ?? '')
  return {
    ok: onOk && offOk,
    detail: `on: ${onOk ? 'thinks' : 'no thinking'}, off: ${offOk ? 'quiet' : 'still thinks'}`,
  }
}

async function vision(model) {
  const res = await chat(
    model,
    [
      {
        role: 'user',
        content: 'What colour is this image? Answer in one word.',
        images: [redPng()],
      },
    ],
    { think: false },
  )
  const answer = (res.message?.content ?? '').trim()
  return { ok: /red/i.test(answer), detail: `answered "${answer.slice(0, 40)}"` }
}

async function parallel(model) {
  const ask = () => chat(model, [{ role: 'user', content: 'Name three rivers.' }], { think: false })
  const start = Date.now()
  await ask()
  const single = Date.now() - start
  const both = Date.now()
  const results = await Promise.allSettled([ask(), ask()])
  const together = Date.now() - both
  const ok = results.every((r) => r.status === 'fulfilled')
  return { ok, detail: `one: ${single} ms, two at once: ${together} ms` }
}

async function check(guard, model) {
  say(`\n${model}`)
  const show = await api('/api/show', { model }).catch(() => null)
  if (show === null) {
    say('  skip: not installed (this script never downloads)')
    return
  }
  const caps = show.capabilities ?? []
  const trained = Object.entries(show.model_info ?? {}).find(([k]) => k.endsWith('context_length'))
  say(
    `  reports: ${caps.join(', ')}; ${show.details?.format} ${show.details?.quantization_level ?? ''}; trained context ${trained?.[1] ?? '?'}`,
  )
  const ready = await guard.prepare(model)
  if (!ready.ok) {
    say(`  skip live checks: ${ready.why}`)
    return
  }
  try {
    await chat(model, [{ role: 'user', content: 'Hi' }], {
      think: false,
      options: { num_predict: 4 },
    })
    const where = await runnerOf(model)
    say(
      `  runner: ${where.runner}; loaded context ${where.contextLength ?? '?'}; keep-alive until ${where.expiresAt ?? '?'}`,
    )
    const checks = [
      ['tool call', toolCall],
      ['thinking', thinking],
      ['parallel', parallel],
    ]
    if (caps.includes('vision')) checks.push(['vision', vision])
    for (const [label, run] of checks) {
      const result = await run(model).catch((error) => ({
        ok: false,
        detail: String(error.message ?? error),
      }))
      say(`  ${result.ok ? 'PASS' : 'FAIL'} ${label}: ${result.detail}`)
    }
  } finally {
    await guard.release(model)
  }
}

async function main() {
  const models = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
  if (models.length === 0) {
    say('Usage: node scripts/check-fast-picks.mjs <installed tag> [<installed tag> ...]')
    process.exitCode = 2
    return
  }
  const guard = createLoadGuard()
  try {
    for (const model of models) await check(guard, model)
  } finally {
    await guard.unloadMine()
  }
}

main().catch((error) => {
  say(`check failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
