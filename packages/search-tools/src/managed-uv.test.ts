import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DDGS_VERSION } from '@sirus/web'
import { DDGS_REQUIREMENTS } from './ddgs-requirements.js'
import { allowListedEnv, resolveManagedUv } from './managed-uv.js'
import { uvVersionDir } from './paths.js'
import { writeInstallRecord } from './record.js'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sirus-muv-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function install(): Promise<void> {
  const folder = uvVersionDir(dir, '1.0.0')
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'uv'), '#!/bin/sh\n')
  await writeInstallRecord(dir, {
    version: '1.0.0',
    target: 't',
    executable: 'uv',
    archiveSha256: 'a'.repeat(64),
    installedAt: 1,
  })
}

describe('allowListedEnv', () => {
  it('keeps only the named variables, never the rest', () => {
    const host = {
      PATH: '/usr/bin',
      HOME: '/h',
      TMPDIR: '/t',
      LANG: 'en_US.UTF-8',
      HTTPS_PROXY: 'http://p:1',
      https_proxy: 'http://p:1',
      NO_PROXY: 'localhost',
      PYTHONPATH: '/evil',
      PYTHONSTARTUP: '/evil.py',
      UV_INDEX_URL: 'http://evil',
      UV_PYTHON: '/usr/bin/python3',
      VIRTUAL_ENV: '/v',
      SECRET_TOKEN: 'x',
    }
    expect(allowListedEnv(host)).toEqual({
      PATH: '/usr/bin',
      HOME: '/h',
      TMPDIR: '/t',
      LANG: 'en_US.UTF-8',
      HTTPS_PROXY: 'http://p:1',
      https_proxy: 'http://p:1',
      NO_PROXY: 'localhost',
    })
  })

  it('leaves out variables that are unset', () => {
    expect(allowListedEnv({ PATH: undefined, HOME: '/h' })).toEqual({ HOME: '/h' })
  })
})

describe('resolveManagedUv', () => {
  it('finds nothing before an install, and never falls back to PATH', () => {
    expect(resolveManagedUv(dir, { PATH: '/usr/bin' })).toBeUndefined()
  })

  it('returns an allow-listed environment, the tools folder and the pinned requirements', async () => {
    await install()
    const uv = resolveManagedUv(dir, { PATH: '/usr/bin', HOME: '/h', UV_INDEX_URL: 'http://evil' })
    expect(uv?.command).toBe(join(uvVersionDir(dir, '1.0.0'), 'uv'))
    expect(uv?.cwd).toBe(join(dir, 'tools'))
    expect(uv?.env).toEqual({
      PATH: '/usr/bin',
      HOME: '/h',
      UV_CACHE_DIR: join(dir, 'tools', 'cache'),
      UV_PYTHON_INSTALL_DIR: join(dir, 'tools', 'python'),
      UV_NO_CONFIG: '1',
      UV_MANAGED_PYTHON: '1',
    })
    expect(uv?.requirementsFile).toBe(join(dir, 'tools', 'ddgs-requirements.txt'))
    expect(await readFile(uv?.requirementsFile ?? '', 'utf8')).toBe(DDGS_REQUIREMENTS)
  })
})

describe('the pinned requirements', () => {
  it('pin the ddgs version and give every package at least one hash', () => {
    expect(DDGS_REQUIREMENTS).toContain(`ddgs==${DDGS_VERSION} \\`)
    const entries = DDGS_REQUIREMENTS.split(/\n(?=\S)/).filter((e) => e.includes('=='))
    expect(entries.length).toBeGreaterThanOrEqual(2)
    for (const entry of entries) expect(entry).toMatch(/--hash=sha256:[0-9a-f]{64}/)
  })
})
