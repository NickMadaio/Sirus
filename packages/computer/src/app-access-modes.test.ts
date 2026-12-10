import { describe, expect, it } from 'vitest'
import { createKit, snapshotResult, type Kit } from './__fixtures__/computer-kit.js'

const acts = (kit: Kit) => kit.calls.filter((c) => c.method === 'act')

/** One button on screen: its title says what a click would do. */
function showing(kit: Kit, title: string) {
  kit.responders.snapshot = (params) =>
    snapshotResult(
      [{ role: 'AXButton', frame: [0, 0, 20, 10], depth: 1, n: 1, title }],
      params.pid ?? 7,
    )
}

async function clickWith(level: 'all' | 'critical' | 'payments', title: string) {
  const kit = await createKit({
    sensitiveAsks: level,
    answer: (request) => ({
      approve: request.items.map((item) => item.id),
      scope: 'always',
    }),
  })
  await kit.store.grant({ bundleId: 'com.apple.mail', name: 'Mail' }, 'always', 'act')
  showing(kit, title)
  await kit.run('computer_snapshot', {})
  await kit.run('computer_click', { n: 1 })
  return kit.asked.filter((request) => request.id.startsWith('sensitive:')).length
}

describe('which actions still ask, by how strict the mode is', () => {
  it.each([
    ['Send', { all: 1, critical: 0, payments: 0 }],
    ['Submit', { all: 1, critical: 0, payments: 0 }],
    ['Delete', { all: 1, critical: 1, payments: 0 }],
    ['Pay now', { all: 1, critical: 1, payments: 1 }],
    ['Compose', { all: 0, critical: 0, payments: 0 }],
  ] as const)('clicking "%s"', async (title, expected) => {
    expect(await clickWith('all', title)).toBe(expected.all)
    expect(await clickWith('critical', title)).toBe(expected.critical)
    expect(await clickWith('payments', title)).toBe(expected.payments)
  })

  it('a settings change asks only in the strictest level', async () => {
    for (const [level, expected] of [
      ['all', 1],
      ['critical', 0],
      ['payments', 0],
    ] as const) {
      const kit = await createKit({
        sensitiveAsks: level,
        answer: (request) => ({ approve: request.items.map((item) => item.id), scope: 'always' }),
      })
      kit.state.front = { name: 'System Settings', bundleId: 'com.apple.systempreferences', pid: 9 }
      await kit.store.grant(kit.state.front, 'always', 'act')
      showing(kit, 'Wi-Fi')
      await kit.run('computer_snapshot', {})
      await kit.run('computer_click', { n: 1 })
      expect(kit.asked.filter((r) => r.id.startsWith('sensitive:'))).toHaveLength(expected)
    }
  })
})

describe('the strongest "don\'t ask" level (autoGrant)', () => {
  it('uses any app, reading and acting, without an access card', async () => {
    const kit = await createKit({ autoGrant: true, sensitiveAsks: 'payments' })
    expect((await kit.run('computer_snapshot', {})).ok).toBe(true)
    showing(kit, 'Compose')
    await kit.run('computer_snapshot', {})
    expect((await kit.run('computer_click', { n: 1 })).ok).toBe(true)
    expect(kit.asked).toHaveLength(0)
    expect(acts(kit)).toHaveLength(1)
  })

  it('still asks before a payment', async () => {
    const kit = await createKit({
      autoGrant: true,
      sensitiveAsks: 'payments',
      answer: () => ({ approve: [] }),
    })
    showing(kit, 'Buy now')
    await kit.run('computer_snapshot', {})
    const result = await kit.run('computer_click', { n: 1 })
    expect(result.ok).toBe(false)
    expect(kit.asked).toHaveLength(1)
    expect(acts(kit)).toHaveLength(0)
  })

  it('never uses an app on the deny list, nor SIRUS itself', async () => {
    const kit = await createKit({ autoGrant: true })
    kit.state.front = { name: '1Password', bundleId: 'com.1password.1password', pid: 3 }
    expect((await kit.run('computer_snapshot', {})).ok).toBe(false)
    kit.state.front = { name: 'SIRUS', bundleId: 'app.sirus.desktop', pid: 4 }
    const own = await kit.run('computer_snapshot', {})
    expect(own.ok).toBe(false)
    expect(own.ok ? '' : own.error.message).toContain('behind SIRUS')
    expect(kit.asked).toHaveLength(0)
  })
})

describe('asking about an app', () => {
  it('opens one card per app however many calls wait on it', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const kit = await createKit({ answer: () => ({ approve: ['act'], scope: 'once' }) })
    const slow = kit.run.bind(kit)
    const pending = [
      slow('computer_snapshot', {}),
      slow('computer_snapshot', {}),
      slow('computer_snapshot', {}),
    ]
    release()
    await gate
    const results = await Promise.all(pending)
    expect(results.every((r) => r.ok)).toBe(true)
    expect(kit.asked).toHaveLength(1)
  })

  it('shares one answer: a refusal refuses the calls that waited on it', async () => {
    const kit = await createKit({ answer: () => ({ approve: [] }) })
    const results = await Promise.all([
      kit.run('computer_snapshot', {}),
      kit.run('computer_snapshot', {}),
    ])
    expect(results.map((r) => r.ok)).toEqual([false, false])
    expect(kit.asked).toHaveLength(1)
  })

  it('remembers an approval for the rest of the session, not one call', async () => {
    const kit = await createKit({ answer: () => ({ approve: ['act'], scope: 'once' }) })
    await kit.run('computer_snapshot', {})
    showing(kit, 'Compose')
    await kit.run('computer_snapshot', {})
    await kit.run('computer_click', { n: 1 })
    await kit.run('computer_snapshot', {})
    expect(kit.asked).toHaveLength(1)
  })

  it('says on the card what still asks, and that the approval covers the session', async () => {
    const kit = await createKit({
      answer: () => ({ approve: ['read'], scope: 'once' }),
      sensitiveAsks: 'critical',
    })
    await kit.run('computer_snapshot', {})
    const card = kit.asked[0]
    expect(card?.summary).toContain('this session')
    const act = card?.items.find((item) => item.id === 'act')
    expect(act?.detail).toContain('Payments')
    expect(act?.detail).not.toContain('Send')
  })
})

describe('tools that only open things', () => {
  it('computer_open_app needs no confirm', async () => {
    const kit = await createKit()
    expect(kit.tools.get('computer_open_app')?.tier).toBe('auto')
  })
})

describe('waiting on the user', () => {
  it('stops the tool timeout while a card is open, and starts it again after', async () => {
    const events: string[] = []
    const kit = await createKit({
      answer: () => {
        events.push('asked')
        return { approve: ['read'], scope: 'once' }
      },
    })
    await kit.run(
      'computer_snapshot',
      {},
      {
        pauseTimeout: () => {
          events.push('paused')
          return () => events.push('resumed')
        },
      },
    )
    expect(events).toEqual(['paused', 'asked', 'resumed'])
  })
})
