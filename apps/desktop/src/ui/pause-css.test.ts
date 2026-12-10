import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const STYLES = fileURLToPath(new URL('../styles/', import.meta.url))
const sheets = readdirSync(STYLES)
  .filter((name) => name.endsWith('.css'))
  .map((name) => ({ name, text: readFileSync(join(STYLES, name), 'utf8') }))

describe('pausing motion when the window is unfocused', () => {
  it('never pauses every animation, so one-shot entrances cannot freeze invisible', () => {
    const blanket = sheets.filter(({ text }) =>
      /data-paused\][^{]*\*[^{]*\{[^}]*animation-play-state/.test(text),
    )
    expect(blanket.map((s) => s.name)).toEqual([])
  })

  it('lets every looping animation read the ambient play state', () => {
    const missing = sheets.flatMap(({ name, text }) => {
      const lines = text.split('\n')
      return lines.flatMap((line, i) =>
        /^\s*animation:.*infinite/.test(line) &&
        !(lines[i + 1] ?? '').includes('var(--ambient-play')
          ? [`${name}:${String(i + 1)}`]
          : [],
      )
    })
    expect(missing).toEqual([])
  })

  it('does the same for animation-iteration-count: infinite set on its own', () => {
    const missing = sheets.flatMap(({ name, text }) =>
      [...text.matchAll(/animation-iteration-count:\s*infinite/g)].flatMap((match) => {
        const at = match.index
        const block = text.slice(text.lastIndexOf('{', at), text.indexOf('}', at))
        return block.includes('animation-play-state: var(--ambient-play') ? [] : [name]
      }),
    )
    expect(missing).toEqual([])
  })
})
