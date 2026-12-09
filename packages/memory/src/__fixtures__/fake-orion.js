// A stand-in for ORION: it follows the write rules of 06 section 7 on its own, with no SIRUS code.
// Usage: node fake-orion.js <note-abs-path> <locks-dir> <count> <tag>
import { createHash } from 'node:crypto'
import { hostname } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { promises as fs } from 'node:fs'
import { setTimeout } from 'node:timers'

const [note, locksDir, countText, tag] = process.argv.slice(2)
const count = Number(countText)
const lockFile = path.join(
  locksDir,
  `${encodeURIComponent(process.argv[6] ?? 'Projects/Shared.md')}.lock`,
)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const hash = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex')

async function lock() {
  for (;;) {
    const record = {
      host: hostname(),
      pid: process.pid,
      createdAt: Date.now(),
      ttlMs: 10000,
      token: tag + Math.random(),
    }
    try {
      await fs.writeFile(lockFile, JSON.stringify(record), { flag: 'wx' })
      return record.token
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      await sleep(1 + Math.floor(Math.random() * 6))
    }
  }
}

async function appendOne(line) {
  for (;;) {
    const token = await lock()
    try {
      const before = await fs.readFile(note, 'utf8')
      const after = before.replace('<!-- /brain:log -->', `${line}\n<!-- /brain:log -->`)
      if (hash(await fs.readFile(note, 'utf8')) !== hash(before)) continue
      const tmp = `${note}.${process.pid}.tmp`
      await fs.writeFile(tmp, after)
      await fs.rename(tmp, note)
      return
    } finally {
      const text = await fs.readFile(lockFile, 'utf8').catch(() => '')
      if (text.includes(token)) await fs.rm(lockFile, { force: true })
    }
  }
}

for (let i = 0; i < count; i += 1) await appendOne(`- [${tag}] line ${i}`)
