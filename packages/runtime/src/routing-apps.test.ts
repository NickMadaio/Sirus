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

  const ask = 'can you go into claude and change the permission mode to plan'
  const orchestrated = (text: string) => ({ ...request(text), orchestrator: true })
  const warming = {
    state: () => ({ kind: 'warming' as const }),
    start: () => Promise.resolve({ kind: 'warming' as const }),
    reset: () => undefined,
  }
  const decision = {
    backend: { id: 'x', decide: () => Promise.reject(new Error('unused')) },
    model: 'tev1:0.8b',
    timeoutMs: 1500,
    shuffle: false,
  }

  it('routes an action in a named app to the computer skill while the orchestrator warms up', async () => {
    const routing = createRouting({
      ...base,
      computerAvailable: true,
      installedApps: apps,
      decision,
      warmup: warming,
    })
    const routed = await routing.decide(orchestrated(ask))
    expect(routed.decision.skill).toBe('computer')
    expect(routed.fallback).toBe('warming')
  })

  it('routes it to the computer skill with the orchestrator off, too', async () => {
    const routing = createRouting({ ...base, computerAvailable: true, installedApps: apps })
    expect((await routing.decide(request(ask))).decision.skill).toBe('computer')
  })

  it('keeps a question about a person who shares an app name on chat', async () => {
    const routing = createRouting({ ...base, computerAvailable: true, installedApps: apps })
    const routed = await routing.decide(request('tell me about claude shannon'))
    expect(routed.decision.skill).toBe('chat')
  })

  it('does not route to the computer skill when computer use is off', async () => {
    const routing = createRouting({ ...base, computerAvailable: false, installedApps: apps })
    expect((await routing.decide(request(ask))).decision.skill).not.toBe('computer')
  })

  it('lets a named app beat a screen-reading rule, orchestrator on or off', async () => {
    const text = 'look at my screen and turn on shuffle in Spotify'
    const routing = createRouting({
      ...base,
      computerAvailable: true,
      installedApps: apps,
      decision,
      warmup: warming,
    })
    expect((await routing.decide(request(text))).decision.skill).toBe('computer')
    expect((await routing.decide(orchestrated(text))).decision.skill).toBe('computer')
  })
})
