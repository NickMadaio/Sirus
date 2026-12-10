import { describe, expect, it } from 'vitest'
import type { ExecResult } from '@sirus/platform'
import { cachedTrust, checkHelperTrust, type Trust, type TrustDeps } from './helper-trust.js'

const UID = 501
const FILE =
  '/Users/me/Library/Application Support/SIRUS/helpers/SIRUS Helper.app/Contents/MacOS/sirus-helper'

interface Entry {
  readonly kind?: 'file' | 'dir' | 'link'
  readonly uid?: number
  readonly mode?: number
}

function deps(
  overrides: Record<string, Entry> = {},
  exec?: TrustDeps['exec'],
  platform: NodeJS.Platform = 'darwin',
) {
  const calls: (readonly string[])[] = []
  const lookup = (path: string): Entry => {
    const given = overrides[path]
    if (given !== undefined) return given
    return path === FILE ? { kind: 'file', mode: 0o755 } : { kind: 'dir', mode: 0o755 }
  }
  const result: ExecResult = { code: 0, stdout: '', stderr: '' }
  const value: TrustDeps = {
    lstat: (path) => {
      const entry = lookup(path)
      return {
        isFile: () => (entry.kind ?? 'dir') === 'file',
        isSymbolicLink: () => entry.kind === 'link',
        uid: entry.uid ?? UID,
        mode: entry.mode ?? 0o755,
      }
    },
    realpath: (path) => path,
    uid: UID,
    platform,
    exec:
      exec ??
      ((command, args) => {
        calls.push([command, ...args])
        return Promise.resolve(result)
      }),
  }
  return { value, calls }
}

const reason = async (d: TrustDeps) => {
  const trust = await checkHelperTrust(FILE, d)
  return trust.ok ? 'ok' : trust.reason
}

describe('helper trust', () => {
  it('accepts a private, signed helper, and checks the whole .app bundle', async () => {
    const { value, calls } = deps()
    expect(await reason(value)).toBe('ok')
    expect(calls).toEqual([
      [
        'codesign',
        '--verify',
        '--strict',
        '/Users/me/Library/Application Support/SIRUS/helpers/SIRUS Helper.app',
      ],
    ])
  })

  it('refuses a symlink, a directory and a missing file', async () => {
    expect(await reason(deps({ [FILE]: { kind: 'link' } }).value)).toContain('regular file')
    expect(await reason(deps({ [FILE]: { kind: 'dir' } }).value)).toContain('regular file')
    const missing = deps().value
    expect(
      await reason({
        ...missing,
        lstat: () => {
          throw new Error('ENOENT')
        },
      }),
    ).toContain('could not be inspected')
  })

  it('refuses a file owned by someone else, writable by others, or not executable', async () => {
    expect(await reason(deps({ [FILE]: { kind: 'file', uid: 999, mode: 0o755 } }).value)).toContain(
      'another user',
    )
    expect(await reason(deps({ [FILE]: { kind: 'file', mode: 0o775 } }).value)).toContain(
      'can write',
    )
    expect(await reason(deps({ [FILE]: { kind: 'file', mode: 0o666 } }).value)).toContain(
      'can write',
    )
    expect(await reason(deps({ [FILE]: { kind: 'file', mode: 0o644 } }).value)).toContain(
      'not executable',
    )
  })

  it('refuses folders above it that others can change', async () => {
    const dir = '/Users/me/Library/Application Support/SIRUS'
    expect(await reason(deps({ [dir]: { mode: 0o777 } }).value)).toContain(
      'writable by other users',
    )
    expect(await reason(deps({ [dir]: { mode: 0o775 } }).value)).toContain(
      'writable by other users',
    )
    expect(await reason(deps({ [dir]: { uid: 999 } }).value)).toContain('another user')
  })

  it('lets root-owned system folders be group-writable (admin group)', async () => {
    expect(await reason(deps({ '/Users': { uid: 0, mode: 0o775 } }).value)).toBe('ok')
  })

  it('refuses when the signature does not verify, fails, or cannot run', async () => {
    const bad = deps({}, () => Promise.resolve({ code: 1, stdout: '', stderr: 'invalid' }))
    expect(await reason(bad.value)).toContain('signature')
    const broken = deps({}, () => Promise.reject(new Error('no codesign')))
    expect(await reason(broken.value)).toContain('signature')
  })

  it('skips the signature check off macOS', async () => {
    const { value, calls } = deps({}, undefined, 'linux')
    expect(await reason(value)).toBe('ok')
    expect(calls).toEqual([])
  })

  it('checks the file itself when it is not inside an .app', async () => {
    const plain = '/Users/me/bin/helper'
    const { value, calls } = deps({ [plain]: { kind: 'file', mode: 0o755 } })
    await checkHelperTrust(plain, value)
    expect(calls[0]?.[3]).toBe(plain)
  })
})

describe('cachedTrust', () => {
  const setup = (results: Trust[]) => {
    let runs = 0
    let stamp: string | undefined = 'a'
    const check = cachedTrust(
      () => {
        runs += 1
        return Promise.resolve(
          results[Math.min(runs - 1, results.length - 1)] ?? { ok: true as const },
        )
      },
      () => stamp,
    )
    return { check, runs: () => runs, setStamp: (s: string | undefined) => (stamp = s) }
  }

  it('checks a helper once while its file is unchanged', async () => {
    const t = setup([{ ok: true }])
    await t.check('/h')
    await t.check('/h')
    expect(t.runs()).toBe(1)
  })

  it('checks again when the file changes or the stamp cannot be read', async () => {
    const t = setup([{ ok: true }])
    await t.check('/h')
    t.setStamp('b')
    await t.check('/h')
    t.setStamp(undefined)
    await t.check('/h')
    await t.check('/h')
    expect(t.runs()).toBe(4)
  })

  it('never remembers a refusal', async () => {
    const t = setup([{ ok: false, reason: 'x' }, { ok: true }])
    expect(await t.check('/h')).toEqual({ ok: false, reason: 'x' })
    expect(await t.check('/h')).toEqual({ ok: true })
    expect(t.runs()).toBe(2)
  })

  it('shares one check between callers that overlap', async () => {
    const t = setup([{ ok: true }])
    await Promise.all([t.check('/h'), t.check('/h'), t.check('/h')])
    expect(t.runs()).toBe(1)
  })
})
