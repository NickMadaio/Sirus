import { describe, expect, it, vi } from 'vitest'
import type { LookupAll } from '@sirus/web'
import { resolveTarget } from './proxy-vet.js'

const answers =
  (table: Record<string, readonly string[]>): LookupAll =>
  (host) => {
    const found = table[host]
    if (found === undefined) return Promise.reject(new Error('ENOTFOUND'))
    return Promise.resolve(
      found.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
    )
  }

const none: ReadonlySet<string> = new Set()

describe('resolveTarget', () => {
  it('resolves a public name once and pins the first answer', async () => {
    const lookup = vi.fn(answers({ 'example.test': ['93.184.216.34', '93.184.216.35'] }))
    expect(await resolveTarget('Example.TEST.', none, { lookup })).toEqual({
      ok: true,
      address: '93.184.216.34',
    })
    expect(lookup).toHaveBeenCalledTimes(1)
  })

  it('takes public IP literals as they are, without a lookup', async () => {
    const lookup = vi.fn(answers({}))
    expect(await resolveTarget('[2606:4700::1111]', none, { lookup })).toEqual({
      ok: true,
      address: '2606:4700::1111',
    })
    expect(lookup).not.toHaveBeenCalled()
  })

  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '192.168.0.1',
    '169.254.169.254',
    '100.64.0.1',
    '224.0.0.1',
    '[::1]',
    '[fd00::1]',
    '[fe80::1]',
    '[::ffff:127.0.0.1]',
    'localhost',
    'printer.local',
  ])('refuses %s', async (host) => {
    const result = await resolveTarget(host, none, { lookup: answers({}) })
    expect(result).toMatchObject({ ok: false })
  })

  it('refuses a name with any private answer (a rebinding name)', async () => {
    const lookup = answers({ 'rebind.test': ['93.184.216.34', '127.0.0.1'] })
    expect(await resolveTarget('rebind.test', none, { lookup })).toEqual({
      ok: false,
      reason: 'rebind.test resolves to a local or private-network address',
    })
  })

  it('refuses a name that does not resolve, or resolves to nothing', async () => {
    expect(await resolveTarget('gone.test', none, { lookup: answers({}) })).toEqual({
      ok: false,
      reason: 'gone.test could not be found',
    })
    expect(
      await resolveTarget('empty.test', none, { lookup: answers({ 'empty.test': [] }) }),
    ).toEqual({ ok: false, reason: 'empty.test could not be found' })
  })

  it('lets a host the user typed reach the private network, still pinned to one answer', async () => {
    const allowed = new Set(['192.168.1.5', 'nas.local'])
    const lookup = answers({ 'nas.local': ['192.168.1.9'] })
    expect(await resolveTarget('192.168.1.5', allowed, { lookup })).toEqual({
      ok: true,
      address: '192.168.1.5',
    })
    expect(await resolveTarget('nas.local', allowed, { lookup })).toEqual({
      ok: true,
      address: '192.168.1.9',
    })
    expect(await resolveTarget('192.168.1.6', allowed, { lookup })).toMatchObject({ ok: false })
  })
})
