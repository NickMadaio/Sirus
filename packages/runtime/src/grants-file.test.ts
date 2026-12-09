import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_DENY_LIST, createGrantStore } from '@sirus/computer'
import { GRANTS_FILE, createGrantsFile, writeFileAtomic } from './grants-file.js'
import { tempDir } from './testing/harness.js'

const MAIL = { bundleId: 'com.apple.mail', name: 'Mail' }

describe('the grants file', () => {
  it('reads as undefined when there is no file', async () => {
    const file = createGrantsFile(join(tempDir('grants'), GRANTS_FILE))
    expect(await file.read()).toBeUndefined()
  })

  it('round-trips lasting grants through the grant store, in a private file', async () => {
    const path = join(tempDir('grants'), 'nested', GRANTS_FILE)
    const first = await createGrantStore({
      persistence: createGrantsFile(path),
      denyList: DEFAULT_DENY_LIST,
    })
    await first.grant(MAIL, 'always', 'read')
    await first.grant({ bundleId: 'com.apple.notes', name: 'Notes' }, 'once', 'act')
    expect((await stat(path)).mode & 0o777).toBe(0o600)
    const second = await createGrantStore({
      persistence: createGrantsFile(path),
      denyList: DEFAULT_DENY_LIST,
    })
    expect(second.grants()).toEqual([{ ...MAIL, duration: 'always', scope: 'read' }])
    expect(second.loadWarning).toBeUndefined()
  })

  it('leaves no temp files behind, and replaces the file whole', async () => {
    const dir = tempDir('grants')
    const path = join(dir, GRANTS_FILE)
    await writeFileAtomic(path, 'one')
    await writeFileAtomic(path, 'two')
    expect(await readFile(path, 'utf8')).toBe('two')
    expect(await readdir(dir)).toEqual([GRANTS_FILE])
  })

  it('cleans up the temp file when the target cannot be replaced', async () => {
    const dir = tempDir('grants')
    const path = join(dir, GRANTS_FILE)
    await mkdir(path)
    await writeFile(join(path, 'keep'), 'x')
    await expect(writeFileAtomic(path, 'data')).rejects.toBeDefined()
    expect(await readdir(dir)).toEqual([GRANTS_FILE])
  })

  it('a corrupt file starts the store with no grants and a warning', async () => {
    const path = join(tempDir('grants'), GRANTS_FILE)
    await writeFile(path, '{not json')
    const store = await createGrantStore({
      persistence: createGrantsFile(path),
      denyList: DEFAULT_DENY_LIST,
    })
    expect(store.grants()).toEqual([])
    expect(store.loadWarning).toContain('Could not read the saved app permissions')
  })
})
