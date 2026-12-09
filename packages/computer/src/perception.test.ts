import { describe, expect, it } from 'vitest'
import { renderUpdate, diffObservations, isEmptyDiff, renderDiff } from './observation-diff.js'
import {
  actionableCount,
  observationFromOcr,
  observationFromSnapshot,
  renderObservation,
  shortRole,
  type Observation,
  type ObservedNode,
} from './observation.js'
import { chooseObservation, type PerceptionState } from './perception.js'

const app = { bundleId: 'com.apple.mail', name: 'Mail', windowTitle: 'Inbox' }
const node = (
  n: number | undefined,
  label: string,
  value?: string,
  role = 'AXButton',
): ObservedNode => ({
  ...(n === undefined ? {} : { n }),
  role,
  label,
  ...(value === undefined ? {} : { value }),
  frame: [0, 0, 10, 10],
})
const obs = (nodes: ObservedNode[], source: Observation['source'] = 'ax'): Observation => ({
  source,
  app,
  nodes,
  truncated: false,
})
const rich = obs([node(1, 'A'), node(2, 'B'), node(3, 'C'), node(4, 'D')])
const thin = obs([node(1, 'A')])
const ocr = (count: number) =>
  obs(
    Array.from({ length: count }, (_, i) => ({
      box: i + 1,
      role: 'OCRText',
      label: `t${String(i)}`,
      frame: [0, 0, 1, 1] as const,
    })),
    'ocr',
  )

function state(observations: Observation[], extra: Partial<PerceptionState> = {}): PerceptionState {
  return {
    observations,
    lastActionFailed: false,
    hasVision: false,
    groundingConfigured: false,
    ...extra,
  }
}

describe('chooseObservation', () => {
  it('starts with the accessibility tree', () => {
    expect(chooseObservation(state([]))).toBe('ax')
  })
  it('stops when the tree is rich and the last action worked', () => {
    expect(chooseObservation(state([rich]))).toBe('enough')
  })
  it('goes to OCR when the tree is empty or thin', () => {
    expect(chooseObservation(state([obs([])]))).toBe('ocr')
    expect(chooseObservation(state([thin]))).toBe('ocr')
  })
  it('goes to OCR when the last action failed, even with a rich tree', () => {
    expect(chooseObservation(state([rich], { lastActionFailed: true }))).toBe('ocr')
  })
  it('stops after useful OCR', () => {
    expect(chooseObservation(state([thin, ocr(5)]))).toBe('enough')
  })
  it('uses a screenshot only when the model has vision', () => {
    const seen = [thin, ocr(0)]
    expect(chooseObservation(state(seen))).toBe('enough')
    expect(chooseObservation(state(seen, { hasVision: true }))).toBe('screenshot')
  })
  it('falls back to grounding last, only if configured', () => {
    const seen = [thin, ocr(0), obs([], 'screenshot')]
    expect(chooseObservation(state(seen, { hasVision: true }))).toBe('enough')
    expect(chooseObservation(state(seen, { hasVision: true, groundingConfigured: true }))).toBe(
      'grounding',
    )
    expect(
      chooseObservation(
        state([...seen, obs([], 'grounding')], { hasVision: true, groundingConfigured: true }),
      ),
    ).toBe('enough')
  })
  it('can use grounding on a text-only model', () => {
    expect(chooseObservation(state([thin, ocr(0)], { groundingConfigured: true }))).toBe(
      'grounding',
    )
  })
})

describe('observations', () => {
  it('builds from a helper snapshot, using static text content as the label', () => {
    const observation = observationFromSnapshot(app, {
      pid: 1,
      nodeCount: 3,
      actionable: 1,
      visited: 3,
      truncated: true,
      elapsedMs: 1,
      nodes: [
        { role: 'AXTextField', frame: [0, 0, 5, 5], depth: 1, n: 1, title: 'To', value: 'bob' },
        { role: 'AXStaticText', frame: [0, 0, 5, 5], depth: 1, value: 'Hello there' },
        { role: 'AXButton', frame: [0, 0, 5, 5], depth: 1, n: 2, description: 'Send' },
      ],
    })
    expect(actionableCount(observation)).toBe(2)
    expect(renderObservation(observation)).toBe(
      [
        'Mail - "Inbox" (ax)',
        '[1] textfield "To" = "bob"',
        '[2] button "Send"',
        '    statictext "Hello there"',
        '(the tree was cut off; scroll or look again for more)',
      ].join('\n'),
    )
  })

  it('numbers OCR boxes and drops low-confidence ones', () => {
    const observation = observationFromOcr(app, [
      { text: 'Hello', frame: [0, 0, 1, 1], confidence: 0.9 },
      { text: 'noise', frame: [0, 0, 1, 1], confidence: 0.1 },
      { text: '  ', frame: [0, 0, 1, 1], confidence: 0.9 },
      { text: 'World', frame: [0, 0, 1, 1], confidence: 0.8 },
    ])
    expect(renderObservation(observation)).toContain('(b2) ocrtext "World"')
    expect(observation.nodes).toHaveLength(2)
  })

  it('caps long output and says so', () => {
    const many = obs(Array.from({ length: 10 }, (_, i) => node(i + 1, `b${String(i)}`)))
    const text = renderObservation(many, 4)
    expect(text).toContain('... 6 more not shown')
    expect(renderObservation(obs([]))).toContain('(nothing visible)')
  })

  it('clips long labels and shortens roles', () => {
    expect(renderObservation(obs([node(1, 'x'.repeat(200))]))).toContain('…')
    expect(shortRole('')).toBe('element')
    expect(renderObservation({ ...obs([]), app: { bundleId: 'a', name: 'A' } })).toMatch(
      /^A \(ax\)/,
    )
  })
})

describe('diffing', () => {
  const before = obs([
    node(1, 'To', 'a', 'AXTextField'),
    node(2, 'Send'),
    node(3, 'Archive'),
    node(undefined, 'Hi', undefined, 'AXStaticText'),
    node(4, 'x'),
    node(5, 'y'),
    node(6, 'z'),
    node(7, 'w'),
  ])
  const after = obs([
    node(1, 'To', 'ab', 'AXTextField'),
    node(2, 'Send'),
    node(3, 'Reply'),
    node(undefined, 'Hi', undefined, 'AXStaticText'),
    node(4, 'x'),
    node(5, 'y'),
    node(6, 'z'),
    node(7, 'w'),
  ])

  it('finds added, removed and changed nodes', () => {
    const diff = diffObservations(before, after)
    expect(diff.added.map((n) => n.label)).toEqual(['Reply'])
    expect(diff.removed.map((n) => n.label)).toEqual(['Archive'])
    expect(diff.changed.map((c) => c.after.value)).toEqual(['ab'])
    expect(diff.unchanged).toBe(6)
    expect(renderDiff(diff, after)).toContain(
      '~ [1] textfield "To" = "ab" (was [1] textfield "To" = "a")',
    )
  })

  it('treats a renumbered node as changed and tells apart repeated labels', () => {
    const a = obs([node(1, 'OK'), node(2, 'OK')])
    const b = obs([node(1, 'OK'), node(3, 'OK')])
    const diff = diffObservations(a, b)
    expect(diff.changed).toHaveLength(1)
    expect(diff.unchanged).toBe(1)
  })

  it('reports no change', () => {
    const diff = diffObservations(before, before)
    expect(isEmptyDiff(diff)).toBe(true)
    expect(renderDiff(diff, before)).toContain('No change since the last look.')
  })

  it('renderUpdate sends only the diff for the same window, and the whole screen otherwise', () => {
    expect(renderUpdate(before, after)).toContain('1 added, 1 removed, 1 changed')
    expect(renderUpdate(undefined, after)).toBe(renderObservation(after))
    const other = { ...after, app: { ...app, windowTitle: 'Sent' } }
    expect(renderUpdate(before, other)).toBe(renderObservation(other))
    const rewritten = obs([node(1, 'Q'), node(2, 'R')])
    expect(renderUpdate(before, rewritten)).toBe(renderObservation(rewritten))
    expect(renderUpdate(obs([]), obs([]))).toContain('(nothing visible)')
  })
})
