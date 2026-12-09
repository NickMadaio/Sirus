import { spawn } from 'node:child_process'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { createNoteWriter } from './note-writer.js'
import { cleanupTemp, makeBrain, tempDir } from './test-helpers.js'

afterEach(cleanupTemp)

const NOTE = 'Projects/Shared.md'
const COUNT = 1000
const START = '# Shared\n\n<!-- brain:log -->\n<!-- /brain:log -->\n'
const FAKE_ORION = fileURLToPath(new URL('./__fixtures__/fake-orion.js', import.meta.url))

function lineNumbers(text: string, tag: string): readonly number[] {
  const pattern = new RegExp(`\\[${tag}\\] line (\\d+)$`)
  return text.split('\n').flatMap((line) => {
    const hit = pattern.exec(line)?.[1]
    return hit === undefined ? [] : [Number(hit)]
  })
}

function expectAll(text: string, tag: string): void {
  const found = lineNumbers(text, tag)
  expect(found).toHaveLength(COUNT)
  expect(new Set(found).size).toBe(COUNT)
}

describe('concurrent appends to one note', () => {
  it('two SIRUS writer instances lose no line', { timeout: 90_000 }, async () => {
    const brain = await makeBrain(await tempDir())
    const a = createNoteWriter({ brain, author: 'a' })
    const b = createNoteWriter({ brain, author: 'b' })
    await a.write(NOTE, START, null)
    const run = async (writer: typeof a, tag: string): Promise<void> => {
      for (let i = 0; i < COUNT; i += 1) {
        const result = await writer.appendLog(NOTE, `line ${String(i)}`)
        if (!result.ok) throw new Error(`${tag} ${String(i)}: ${result.message}`)
      }
    }
    await Promise.all([run(a, 'a'), run(b, 'b')])
    const text = (await a.read(NOTE))?.content ?? ''
    expectAll(text, 'a')
    expectAll(text, 'b')
  })

  it('SIRUS and a separate fake ORION process lose no line', { timeout: 90_000 }, async () => {
    const brain = await makeBrain(await tempDir())
    const sirus = createNoteWriter({ brain, author: 'sirus' })
    await sirus.write(NOTE, START, null)
    const locksDir = path.join(brain.root, '.brain', 'locks')
    const child = spawn(
      process.execPath,
      [FAKE_ORION, path.join(brain.root, NOTE), locksDir, String(COUNT), 'orion', NOTE],
      { stdio: 'inherit' },
    )
    const exited = new Promise<number | null>((resolve) => child.on('exit', resolve))
    for (let i = 0; i < COUNT; i += 1) {
      const result = await sirus.appendLog(NOTE, `line ${String(i)}`)
      if (!result.ok) throw new Error(result.message)
    }
    expect(await exited).toBe(0)
    const text = await fsp.readFile(path.join(brain.root, NOTE), 'utf8')
    expectAll(text, 'sirus')
    expectAll(text, 'orion')
  })
})
