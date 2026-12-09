import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, parse } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applySetupBrain, checkBrainPath } from './brain-step.js'
import { baseSettings, testDeps } from './testing/fakes.js'

function deps() {
  const d = testDeps()
  mkdirSync(join(d.homeDir, 'Documents'), { recursive: true })
  mkdirSync(d.dataDir, { recursive: true })
  return d
}

describe('brain folders that are refused', () => {
  it('refuses the home folder itself and the filesystem root', async () => {
    const d = deps()
    await expect(checkBrainPath(d, d.homeDir)).rejects.toThrow(/home folder/)
    await expect(checkBrainPath(d, parse(d.homeDir).root)).rejects.toThrow(/system folder/)
  })

  it('refuses a folder that contains the home folder', async () => {
    const d = deps()
    await expect(checkBrainPath(d, join(d.homeDir, '..'))).rejects.toThrow(/home folder/)
  })

  it('refuses system folders, and anything inside them', async () => {
    const d = deps()
    for (const path of ['/etc', '/etc/brain', '/usr/local/brain', '/System/Library', '/var/db']) {
      await expect(checkBrainPath(d, path)).rejects.toThrow(/system folder/)
    }
  })

  it('refuses a folder that holds the data folder, and the data folder itself', async () => {
    const d = deps()
    await expect(checkBrainPath(d, join(d.dataDir, '..'))).rejects.toThrow()
    await expect(checkBrainPath(d, d.dataDir)).rejects.toThrow(/data folder/)
  })

  it('treats a name that starts with two dots as inside, not outside', async () => {
    const d = deps()
    await expect(checkBrainPath(d, join(d.dataDir, '..hidden'))).rejects.toThrow(/data folder/)
    const sibling = join(d.dataDir, '..', '..sibling')
    await expect(checkBrainPath(d, sibling)).resolves.toBeTypeOf('string')
  })

  it('refuses workspace folders and the folders above them', async () => {
    const d = deps()
    const work = join(d.homeDir, 'Projects', 'app')
    mkdirSync(work, { recursive: true })
    await expect(checkBrainPath(d, work, [work])).rejects.toThrow(/workspace/)
    await expect(checkBrainPath(d, join(d.homeDir, 'Projects'), [work])).rejects.toThrow(
      /workspace/,
    )
    await expect(checkBrainPath(d, join(d.homeDir, 'Documents', 'Brain'), [work])).resolves.toBe(
      join(d.homeDir, 'Documents', 'Brain'),
    )
  })

  it('follows a link into the data folder before it decides', async () => {
    const d = deps()
    const link = join(d.homeDir, 'link')
    symlinkSync(d.dataDir, link)
    await expect(checkBrainPath(d, join(link, 'brain'))).rejects.toThrow(/data folder/)
    await expect(
      applySetupBrain(d, baseSettings, { action: 'create', path: join(link, 'brain') }),
    ).rejects.toThrow(/data folder/)
  })

  it('applies the same rules to a folder given to adopt or locate', async () => {
    const d = deps()
    await expect(
      applySetupBrain(d, baseSettings, { action: 'adopt', path: d.homeDir }),
    ).rejects.toThrow(/home folder/)
    await expect(
      applySetupBrain(
        d,
        { ...baseSettings, workspaceRoots: [d.homeDir] },
        {
          action: 'create',
          path: join(d.homeDir, 'Documents', 'Brain'),
        },
      ),
    ).resolves.toBeDefined()
  })
})

describe('adopting a folder with no notes', () => {
  it('asks for a yes when there are no .md files at all', async () => {
    const d = deps()
    const target = join(d.homeDir, 'Photos')
    mkdirSync(target)
    writeFileSync(join(target, 'a.jpg'), 'x')
    const error = await applySetupBrain(d, baseSettings, { action: 'adopt', path: target }).catch(
      (e: unknown) => e,
    )
    expect(error).toMatchObject({ code: 'validation', details: { needsConfirm: 'empty-folder' } })
    const done = await applySetupBrain(d, baseSettings, {
      action: 'adopt',
      path: target,
      confirmEmpty: true,
    })
    expect(done.done.brain.mode).toBe('adopted')
  })

  it('does not ask when notes are in a sub-folder', async () => {
    const d = deps()
    const target = join(d.homeDir, 'Notes')
    mkdirSync(join(target, 'deep'), { recursive: true })
    writeFileSync(join(target, 'deep', 'a.md'), 'hi')
    await expect(
      applySetupBrain(d, baseSettings, { action: 'adopt', path: target }),
    ).resolves.toBeDefined()
  })
})
