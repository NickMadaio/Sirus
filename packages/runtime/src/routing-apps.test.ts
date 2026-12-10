import { describe, expect, it } from 'vitest'
import { createRouting, type RoutingDeps } from './routing.js'
import { scriptedProvider } from './testing/harness.js'

const base = {
  provider: scriptedProvider({ script: [] }),
  profiles: { readFresh: () => Promise.resolve(undefined) } as never,
  clock: { now: () => 0 },
  keepAliveSeconds: 1800,
  roles: undefined,
  policy: undefined,
} satisfies RoutingDeps

const request = (text: string) => ({
  text,
  attachments: undefined,
  cwd: '/nowhere',
  skill: 'auto' as const,
  orchestrator: false,
  signal: new AbortController().signal,
})

const apps = { names: () => Promise.resolve(['Claude', 'Spotify']) }

describe('routing with the apps on this Mac', () => {
  it('sends a request to operate an installed app to the computer skill', async () => {
    const routing = createRouting({ ...base, computerAvailable: true, installedApps: apps })
    const routed = await routing.decide(request("set Claude's effort to max"))
    expect(routed.decision.skill).toBe('computer')
  })

  it('keeps a code request about the same product on code', async () => {
    const routing = createRouting({ ...base, computerAvailable: true, installedApps: apps })
    const routed = await routing.decide(request('claude code bug in my repo'))
    expect(routed.decision.skill).toBe('code')
  })

  it('does not use the apps when the computer skill is off', async () => {
    const routing = createRouting({ ...base, computerAvailable: false, installedApps: apps })
    const routed = await routing.decide(request('change the theme in Spotify'))
    expect(routed.decision.skill).not.toBe('computer')
  })

  it('carries on when the apps cannot be listed', async () => {
    const broken = { names: () => Promise.reject(new Error('no')) }
    const routing = createRouting({ ...base, computerAvailable: true, installedApps: broken })
    const routed = await routing.decide(request('change the theme in Spotify'))
    expect(routed.decision.skill).not.toBe('computer')
  })
})
