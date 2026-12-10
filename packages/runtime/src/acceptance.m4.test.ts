import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ARTICLE_HTML } from '../../web/src/__fixtures__/pages.js'
import { call, collect, createTestCore, finalOf, say } from './testing/harness.js'

const PAGE_A = 'https://docs.test/docs/caching'
const PAGE_B = 'https://other.test/guide/caching'
const SNIPPET_ONLY = 'https://third.test/snippet'

const ddgsRows = JSON.stringify([
  { title: 'Caching', href: PAGE_A, body: 'about caching' },
  { title: 'Guide', href: PAGE_B, body: 'a guide' },
  { title: 'Snippet', href: SNIPPET_ONLY, body: 'never read' },
])

/** The managed uv the install route would have downloaded; SIRUS never looks for one on PATH. */
function installFakeUv(dataDir: string): void {
  const folder = join(dataDir, 'tools', 'uv', '0.0.0')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'uv'), '#!/bin/sh\n', { mode: 0o755 })
  const record = {
    version: '0.0.0',
    target: 't',
    executable: 'uv',
    archiveSha256: 'a'.repeat(64),
    installedAt: 1,
  }
  writeFileSync(join(dataDir, 'tools', 'uv', 'install.json'), JSON.stringify(record))
}

describe('M4: a research turn with no SearXNG and no API key', () => {
  it('searches (ddgs fallback), reads two pages, and cites exactly those two', async () => {
    const t = await createTestCore({
      script: [
        call('q1', 'web_search', { query: 'http caching' }),
        call('p1', 'read_page', { url: PAGE_A, query: 'caching' }),
        call('p2', 'read_page', { url: PAGE_B, query: 'caching' }),
        say('Caching works like this [1][2].\nSources\n[1] Caching - a\n[2] Guide - b'),
      ],
      exec: (command, args) =>
        Promise.resolve(
          command.endsWith('/uv') && args[0] === 'run'
            ? { code: 0, stdout: `${ddgsRows}\n`, stderr: '' }
            : { code: 1, stdout: '', stderr: '' },
        ),
      fetch: (url) =>
        url.endsWith('/robots.txt')
          ? new Response('', { status: 404 })
          : new Response(ARTICLE_HTML, { headers: { 'content-type': 'text/html' } }),
    })
    installFakeUv(t.dataDir)
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, {
      text: 'Research how HTTP caching works and cite sources',
      skill: 'research',
    })
    const events = await collect(turn.events)
    const result = finalOf(events)
    expect(result.ending).toBe('answered')
    expect(result.sources.map((s) => s.location)).toEqual([PAGE_A, PAGE_B])
    expect(result.sources.map((s) => s.n)).toEqual([1, 2])
    const search = events.find((e) => e.type === 'tool.result' && e.callId === 'q1')
    expect(search).toMatchObject({ status: 'ok', untrusted: true })
    expect(t.execCalls.some((c) => c[0]?.endsWith('/uv') === true)).toBe(true)
    expect(t.fetched()).not.toContain(SNIPPET_ONLY)
    const system = t.provider.requests()[0]?.messages[0]?.content ?? ''
    expect(system).toContain('You are doing web research')
    const saved = await t.core.sessions.get(session.id)
    const savedFinal = saved.events.find((e) => e.type === 'final')
    expect(savedFinal?.type === 'final' && savedFinal.result.sources).toHaveLength(2)
  })

  it('lists every source the answer cites, including a search result it did not open', async () => {
    const t = await createTestCore({
      script: [
        call('q1', 'web_search', { query: 'http caching' }),
        call('p1', 'read_page', { url: PAGE_B, query: 'caching' }),
        say(
          [
            'Guide says X [2]. The snippet adds Y [3]. Basics [1].',
            'Sources',
            `[1] Caching - ${PAGE_A}`,
            `[2] Guide - ${PAGE_B}`,
            `[3] Snippet - ${SNIPPET_ONLY}`,
          ].join('\n'),
        ),
      ],
      exec: (command, args) =>
        Promise.resolve(
          command.endsWith('/uv') && args[0] === 'run'
            ? { code: 0, stdout: `${ddgsRows}\n`, stderr: '' }
            : { code: 1, stdout: '', stderr: '' },
        ),
      fetch: (url) =>
        url.endsWith('/robots.txt')
          ? new Response('', { status: 404 })
          : new Response(ARTICLE_HTML, { headers: { 'content-type': 'text/html' } }),
    })
    installFakeUv(t.dataDir)
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'Research caching', skill: 'research' })
    const result = finalOf(await collect(turn.events))
    expect(result.sources.map((s) => [s.n, s.location])).toEqual([
      [1, PAGE_A],
      [2, PAGE_B],
      [3, SNIPPET_ONLY],
    ])
  })

  it('offers web, social and read_document tools only', async () => {
    const t = await createTestCore({ script: [say('ok')] })
    const session = await t.core.sessions.create()
    const turn = await t.core.startTurn(session.id, { text: 'hi', skill: 'research' })
    await collect(turn.events)
    const names = (t.provider.requests()[0]?.tools ?? []).map((tool) => tool.name).sort()
    // The awareness tools exist only on macOS.
    const awareness =
      process.platform === 'darwin'
        ? ['find_files', 'front_app', 'running_apps', 'system_status']
        : []
    expect(names).toEqual(
      ['read_document', 'read_page', 'social_search', 'web_search', ...awareness].sort(),
    )
  })
})
