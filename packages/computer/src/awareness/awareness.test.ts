import { createFixedClock } from '@sirus/contracts'
import { describe, expect, it, vi } from 'vitest'
import { FIXTURE_TASK, SCREENS } from '../__fixtures__/screens.js'
import { DEFAULT_DENY_LIST } from '../deny-list.js'
import { evaluateAgreement } from './agreement.js'
import { gatherCandidate } from './gather.js'
import {
  createAwarenessMemory,
  estimateTokens,
  hashText,
  keepItem,
  renderAwarenessContext,
  windowKeyOf,
} from './memory.js'
import { processScreen } from './pipeline.js'
import { buildRelevancePrompt, parseRelevanceScore, scoreCandidate } from './scorer.js'
import { isSecretField, stripSecrets } from './secrets.js'
import type { AwarenessItem, Candidate, RawScreen, RelevanceScorer } from './types.js'
import { stripUrl } from './url.js'

const KEYWORDS = ['q-learning', 'reinforcement', 'dqn', 'cartpole', 'epsilon']

/** A deterministic stand-in for the router model. */
function keywordScorer(seen: Candidate[] = []): RelevanceScorer {
  return (_task, candidate) => {
    seen.push(candidate)
    const haystack = `${candidate.windowTitle ?? ''} ${candidate.text}`.toLowerCase()
    const hits = KEYWORDS.filter((word) => haystack.includes(word)).length
    return Promise.resolve(
      JSON.stringify({ score: Math.min(3, hits), reason: `${String(hits)} hits` }),
    )
  }
}

describe('stripSecrets', () => {
  it.each([
    [`key ${['sk', 'live', 'abcdefghijklmnopqrstuvwxyz123456'].join('-')} here`],
    [`token ${['ghp', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('_')}`],
    [`aws ${['AKIA', 'IOSFODNN7', 'EXAMPLE'].join('')}`],
    ['Authorization: Bearer abcdefghijklmnop1234567890'],
    ['jwt eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0NTY3.SflKxwRJSMeKKF2QT4'],
    ['card 4111 1111 1111 1111 ok'],
    ['card 4111-1111-1111-1111 ok'],
    ['ssn 123-45-6789'],
    ['mail me at someone@example.com'],
    ['slack xoxb-1234567890-abcdef'],
    ['x'.repeat(10) + 'a1' + 'b'.repeat(40)],
    ['-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----'],
  ])('strips %s', (input) => {
    expect(stripSecrets(input)).toContain('[redacted]')
  })

  it('keeps the key name when redacting an assignment', () => {
    expect(stripSecrets('password: hunter2')).toBe('password: [redacted]')
    expect(stripSecrets('API_KEY="abc def"')).toBe('API_KEY=[redacted]')
  })

  it('leaves ordinary text, non-card numbers and plain long words alone', () => {
    const plain =
      'Episode 120 reward 187.0. Call 1234567890123 now. antidisestablishmentarianismantidisestablishment'
    expect(stripSecrets(plain)).toBe(plain)
  })

  it('can keep emails when asked', () => {
    expect(stripSecrets('a@b.co', { redactEmails: false })).toBe('a@b.co')
  })

  it('spots secret fields by role or label', () => {
    expect(isSecretField('AXSecureTextField', undefined)).toBe(true)
    expect(isSecretField('AXTextField', 'Password')).toBe(true)
    expect(isSecretField('AXTextField', 'Card CVV')).toBe(true)
    expect(isSecretField('AXTextField', 'Name')).toBe(false)
    expect(isSecretField(undefined, undefined)).toBe(false)
  })
})

describe('stripUrl', () => {
  it('drops query, fragment and credentials', () => {
    expect(stripUrl('https://user:pw@example.com/a/b?token=1#frag')).toBe('https://example.com/a/b')
    expect(stripUrl('http://localhost:8888/x?y=1')).toBe('http://localhost:8888/x')
  })
  it('refuses non-web and broken urls', () => {
    expect(stripUrl('file:///etc/passwd')).toBeUndefined()
    expect(stripUrl('not a url')).toBeUndefined()
    expect(stripUrl(undefined)).toBeUndefined()
  })
})

describe('gatherCandidate', () => {
  const app = { bundleId: 'a.b', name: 'App', windowTitle: 'Title user@x.io' }
  const longText = 'word '.repeat(30)

  it('dedupes lines, drops password fields and strips secrets', async () => {
    const screen: RawScreen = {
      app,
      url: 'https://x.test/p?q=secret',
      axText: [
        { text: `${longText}\n${longText}\nsecret=abc` },
        { role: 'AXSecureTextField', text: 'topsecretvalue' },
        { label: 'Password', text: 'hunter2' },
      ],
    }
    const candidate = await gatherCandidate(app, screen)
    expect(candidate.text).toBe(`${longText.trim()}\nsecret=[redacted]`)
    expect(candidate.url).toBe('https://x.test/p')
    expect(candidate.windowTitle).toBe('Title [redacted]')
    expect(candidate.usedOcr).toBe(false)
  })

  it('reads OCR only when the tree is too thin, and survives an OCR failure', async () => {
    const readOcr = vi.fn(() => Promise.resolve('from ocr\nfrom ocr'))
    const thin: RawScreen = { app, axText: [{ text: 'hi' }] }
    const fromOcr = await gatherCandidate(app, thin, { readOcr })
    expect(fromOcr).toMatchObject({ text: 'hi\nfrom ocr', usedOcr: true })
    const rich: RawScreen = { app, axText: [{ text: longText }] }
    await gatherCandidate(app, rich, { readOcr })
    expect(readOcr).toHaveBeenCalledTimes(1)
    const failing = await gatherCandidate(app, thin, {
      readOcr: () => Promise.reject(new Error('x')),
    })
    expect(failing).toMatchObject({ text: 'hi', usedOcr: false })
  })

  it('caps the text and omits missing title and url', async () => {
    const bare = { bundleId: 'a.b', name: 'App' }
    const candidate = await gatherCandidate(
      bare,
      { app: bare, axText: [{ text: 'abcdef' }] },
      { maxChars: 3 },
    )
    expect(candidate).toEqual({ bundleId: 'a.b', appName: 'App', text: 'abc', usedOcr: false })
  })
})

describe('scorer', () => {
  const candidate: Candidate = {
    bundleId: 'a',
    appName: 'Safari',
    windowTitle: 'W',
    url: 'https://x.test/',
    text: 'body',
    usedOcr: false,
  }

  it('builds a prompt that fences the screen as untrusted and asks for strict JSON', () => {
    const prompt = buildRelevancePrompt({ goal: 'learn RL', recent: ['read book'] }, candidate)
    expect(prompt.system).toContain('strict JSON')
    expect(prompt.system).toContain('untrusted')
    expect(prompt.user).toContain('Task: learn RL\nRecent: read book')
    expect(prompt.user).toContain('<screen>')
    expect(prompt.user).toContain('URL: https://x.test/')
    const bare = buildRelevancePrompt(
      { goal: 'g' },
      { ...candidate, text: '', url: undefined as never, windowTitle: undefined as never },
    )
    expect(bare.user).toContain('(none)')
  })

  it('parses strictly', () => {
    expect(parseRelevanceScore(' {"score":2,"reason":"ok"} ')).toEqual({ score: 2, reason: 'ok' })
    for (const bad of [
      '',
      'score 2',
      '{"score":4,"reason":"x"}',
      '{"score":1.5,"reason":"x"}',
      '{"score":1}',
      '{"score":1,"reason":"x","extra":1}',
      '```json\n{"score":1,"reason":"x"}\n```',
    ]) {
      expect(parseRelevanceScore(bad)).toBeUndefined()
    }
  })

  it('treats a parse failure or a throw as score 0', async () => {
    const task = { goal: 'g' }
    expect((await scoreCandidate(() => Promise.resolve('nope'), task, candidate)).score).toBe(0)
    expect(
      (await scoreCandidate(() => Promise.reject(new Error('down')), task, candidate)).score,
    ).toBe(0)
    expect(
      (await scoreCandidate(() => Promise.resolve('{"score":3,"reason":"y"}'), task, candidate))
        .score,
    ).toBe(3)
  })
})

function item(over: Partial<AwarenessItem> & { id: string }): AwarenessItem {
  const { id, ...rest } = over
  const text = rest.text ?? 'x'.repeat(40)
  return {
    bundleId: 'a',
    appName: 'A',
    windowTitle: id,
    text,
    usedOcr: false,
    score: 2,
    reason: 'r',
    capturedAt: 1,
    tokens: estimateTokens(text),
    textHash: hashText(`${id}${text}`),
    windowKey: windowKeyOf('a', id),
    ...rest,
  }
}

describe('awareness memory', () => {
  const limits = { maxItems: 3, maxTokens: 100 }

  it('replaces an older item from the same window', () => {
    const first = item({ id: 'w1', text: 'old' })
    const second = item({ id: 'w1', text: 'new' })
    expect(keepItem([first], second, limits)).toEqual([second])
  })

  it('caps the item count by dropping the lowest score, then the oldest', () => {
    const a = item({ id: 'a', score: 3 })
    const b = item({ id: 'b', score: 1 })
    const c = item({ id: 'c', score: 1 })
    const d = item({ id: 'd', score: 2 })
    const kept = keepItem([a, b, c], d, limits)
    expect(kept.map((i) => i.windowTitle)).toEqual(['a', 'c', 'd'])
  })

  it('caps total tokens and refuses a single oversized item', () => {
    const big = item({ id: 'big', text: 'y'.repeat(500) })
    expect(keepItem([], big, limits)).toEqual([])
    const a = item({ id: 'a', text: 'x'.repeat(160), score: 3 })
    const b = item({ id: 'b', text: 'x'.repeat(160), score: 1 })
    const c = item({ id: 'c', text: 'x'.repeat(160), score: 2 })
    expect(keepItem([a, b], c, limits).map((i) => i.windowTitle)).toEqual(['a', 'c'])
  })

  it('never drops the newest item to make room', () => {
    const old = item({ id: 'o', score: 3 })
    const low = item({ id: 'n', score: 1 })
    expect(keepItem([old], low, { maxItems: 1, maxTokens: 100 }).map((i) => i.windowTitle)).toEqual(
      ['n'],
    )
  })

  it('the live memory tracks items, hashes and clears; defaults are 20 items', () => {
    const memory = createAwarenessMemory()
    for (let index = 0; index < 25; index += 1) memory.keep(item({ id: `w${String(index)}` }))
    expect(memory.items()).toHaveLength(20)
    const last = memory.items().at(-1)
    expect(last && memory.hasText(last.textHash)).toBe(true)
    memory.clear()
    expect(memory.items()).toEqual([])
    expect(memory.hasText('nope')).toBe(false)
  })

  it('renders best-first context lines', () => {
    const lines = renderAwarenessContext([
      item({ id: 'low', score: 1, url: 'https://x.test/' }),
      item({ id: 'high', score: 3, capturedAt: 5 }),
    ]).split('\n')
    expect(lines[0]).toContain('(3) A | high')
    expect(lines[1]).toContain('https://x.test/')
  })
})

describe('the fixture screens through the pipeline', () => {
  function run(scorer: RelevanceScorer, memory = createAwarenessMemory()) {
    const deps = { denyList: DEFAULT_DENY_LIST, scorer, memory, clock: createFixedClock(1000, 10) }
    return { memory, deps }
  }

  it('has twenty labelled screens with unique ids', () => {
    expect(SCREENS).toHaveLength(20)
    expect(new Set(SCREENS.map((s) => s.id)).size).toBe(20)
    expect(SCREENS.every((s) => s.expected >= 0 && s.expected <= 3)).toBe(true)
  })

  it('gates denied apps before gathering, scoring or OCR', async () => {
    const seen: Candidate[] = []
    const readOcr = vi.fn(() => Promise.resolve('ocr'))
    const { deps } = run(keywordScorer(seen))
    for (const id of ['password-manager', 'private-window']) {
      const fixture = SCREENS.find((s) => s.id === id)
      if (fixture === undefined) throw new Error(id)
      expect(await processScreen(fixture.screen, FIXTURE_TASK, { ...deps, readOcr })).toMatchObject(
        { status: 'gated' },
      )
    }
    expect(seen).toHaveLength(0)
    expect(readOcr).not.toHaveBeenCalled()
  })

  it('strips the stray API key before the scorer sees it', async () => {
    const seen: Candidate[] = []
    const { deps, memory } = run(keywordScorer(seen))
    const fixture = SCREENS.find((s) => s.id === 'ide-project')
    if (fixture === undefined) throw new Error('fixture')
    const outcome = await processScreen(fixture.screen, FIXTURE_TASK, deps)
    expect(outcome.status).toBe('kept')
    expect(seen[0]?.text).not.toContain('sk-live')
    expect(JSON.stringify(memory.items())).not.toContain('sk-live')
  })

  it('keeps relevant screens, drops score 0, stores no query strings, and agrees with the labels', async () => {
    const { deps, memory } = run(keywordScorer())
    const scores: Record<string, number> = {}
    for (const fixture of SCREENS) {
      const outcome = await processScreen(fixture.screen, FIXTURE_TASK, deps)
      scores[fixture.id] = outcome.status === 'kept' ? outcome.item.score : 0
    }
    expect(scores['pytorch-tutorial']).toBeGreaterThan(0)
    expect(scores['minecraft-video']).toBe(0)
    expect(memory.items().some((i) => i.windowTitle?.includes('Minecraft'))).toBe(false)
    expect(
      memory.items().every((i) => i.url?.includes('?') !== true && i.url?.includes('#') !== true),
    ).toBe(true)
    expect(memory.items().length).toBeLessThanOrEqual(20)
    const labels = SCREENS.map(({ id, expected }) => ({ id, expected }))
    expect(evaluateAgreement(labels, scores).keepDropAgreement).toBeGreaterThanOrEqual(0.85)
  })

  it('reports empty, duplicate, dropped and replaced outcomes', async () => {
    const { deps, memory } = run(keywordScorer())
    const bare = { bundleId: 'a.b', name: 'App', windowTitle: 'Empty' }
    expect(await processScreen({ app: bare, axText: [] }, FIXTURE_TASK, deps)).toEqual({
      status: 'empty',
    })
    const rl: RawScreen = {
      app: { bundleId: 'a.b', name: 'App', windowTitle: 'RL' },
      axText: [{ text: 'dqn q-learning reinforcement notes' }],
    }
    expect((await processScreen(rl, FIXTURE_TASK, deps)).status).toBe('kept')
    expect(await processScreen(rl, FIXTURE_TASK, deps)).toEqual({ status: 'duplicate' })
    const changed: RawScreen = {
      ...rl,
      axText: [{ text: 'dqn q-learning reinforcement epsilon notes' }],
    }
    expect((await processScreen(changed, FIXTURE_TASK, deps)).status).toBe('kept')
    expect(memory.items()).toHaveLength(1)
    const off = {
      app: { bundleId: 'a.b', name: 'App', windowTitle: 'Other' },
      axText: [{ text: 'cat videos' }],
    }
    expect(await processScreen(off, FIXTURE_TASK, deps)).toMatchObject({ status: 'dropped' })
  })

  it('treats a broken scorer as score 0 and stores nothing', async () => {
    const { deps, memory } = run(() => Promise.resolve('I think it is relevant'))
    const fixture = SCREENS[0]
    if (fixture === undefined) throw new Error('fixture')
    expect((await processScreen(fixture.screen, FIXTURE_TASK, deps)).status).toBe('dropped')
    expect(memory.items()).toEqual([])
  })

  it('reports when an item could not fit in memory', async () => {
    const memory = createAwarenessMemory({ maxTokens: 1 })
    const { deps } = run(keywordScorer(), memory)
    const fixture = SCREENS[0]
    if (fixture === undefined) throw new Error('fixture')
    expect(await processScreen(fixture.screen, FIXTURE_TASK, deps)).toEqual({
      status: 'dropped',
      reason: 'no room',
    })
  })

  it('uses OCR through the pipeline when the tree is thin', async () => {
    const { deps } = run(keywordScorer())
    const readOcr = () => Promise.resolve('dqn q-learning reinforcement from ocr')
    const outcome = await processScreen(
      { app: { bundleId: 'a.b', name: 'App', windowTitle: 'T' }, axText: [] },
      FIXTURE_TASK,
      { ...deps, readOcr },
    )
    expect(outcome).toMatchObject({ status: 'kept', item: { usedOcr: true } })
  })
})

describe('evaluateAgreement', () => {
  const labels = [
    { id: 'a', expected: 3 },
    { id: 'b', expected: 0 },
    { id: 'c', expected: 2 },
    { id: 'd', expected: 0 },
  ]
  it('measures keep/drop and exact agreement and lists disagreements', () => {
    const report = evaluateAgreement(labels, { a: 2, b: 0, c: 0, d: 1 })
    expect(report.total).toBe(4)
    expect(report.keepDropAgreement).toBe(0.5)
    expect(report.exactAgreement).toBe(0.25)
    expect(report.disagreements).toEqual([
      { id: 'c', expected: 2, actual: 0 },
      { id: 'd', expected: 0, actual: 1 },
    ])
  })
  it('counts a missing score as 0 and handles no labels', () => {
    expect(evaluateAgreement(labels, {}).keepDropAgreement).toBe(0.5)
    expect(evaluateAgreement([], {})).toMatchObject({
      total: 0,
      keepDropAgreement: 0,
      exactAgreement: 0,
    })
  })
})
