import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applySetupBrain, findSetupBrain } from './brain-step.js'
import { brainDisplayName } from './brain-candidates.js'
import { baseSettings, testDeps } from './testing/fakes.js'

describe('brainDisplayName', () => {
  it('title-cases the creator, and falls back to the folder name', () => {
    expect(brainDisplayName('orion', '/x/Vault')).toBe("Orion's brain")
    expect(brainDisplayName('my-app', '/x/Vault')).toBe("My App's brain")
    expect(brainDisplayName('ORION', '/x/Vault')).toBe("ORION's brain")
    expect(brainDisplayName('NoteKit', '/x/Vault')).toBe("NoteKit's brain")
    expect(brainDisplayName(undefined, '/x/Second Brain')).toBe('Second Brain')
    expect(brainDisplayName('  ', '/x/Vault/')).toBe('Vault')
  })
})

function documents() {
  const deps = testDeps()
  const docs = join(deps.homeDir, 'Documents')
  mkdirSync(docs, { recursive: true })
  return { deps, docs, noLocator: { ...deps, env: { XDG_DATA_HOME: join(deps.homeDir, 'x') } } }
}

function makeVault(docs: string, name: string): string {
  const root = join(docs, name)
  mkdirSync(join(root, '.obsidian'), { recursive: true })
  mkdirSync(join(root, '00 Inbox'))
  writeFileSync(join(root, '00 Inbox', 'a.md'), 'hello')
  return root
}

describe('the automatic search', () => {
  it('lists an unmarked vault as a choice without writing a marker', async () => {
    const { docs, noLocator } = documents()
    const root = makeVault(docs, 'Vault')
    const find = await findSetupBrain(noLocator, baseSettings, true)
    expect(find.status).toBe('choose')
    expect(find.candidates).toEqual([
      expect.objectContaining({ path: root, kind: 'folder', name: 'Vault', noteCount: 1 }),
    ])
    expect(existsSync(join(root, '.brain'))).toBe(false)
  })

  it('adopting the vault then writes the marker', async () => {
    const { deps, docs } = documents()
    const root = makeVault(docs, 'Vault')
    const { done } = await applySetupBrain(deps, baseSettings, { action: 'adopt', path: root })
    expect(done.brain.mode).toBe('adopted')
    expect(existsSync(join(root, '.brain', 'brain.json'))).toBe(true)
  })

  it('treats a chosen folder that is already a brain as that brain', async () => {
    const { deps, docs } = documents()
    const root = join(docs, 'Made')
    const made = await applySetupBrain(deps, baseSettings, { action: 'create', path: root })
    const again = await applySetupBrain(deps, baseSettings, { action: 'adopt', path: root })
    expect(again.done.brain).toMatchObject({ id: made.done.brain.id, mode: 'created' })
  })

  it('reports where the brain came from', async () => {
    const { deps, docs, noLocator } = documents()
    const made = await applySetupBrain(deps, baseSettings, {
      action: 'create',
      path: join(docs, 'Brain'),
    })
    expect((await findSetupBrain(deps, made.settings, false)).source).toBe('settings')
    expect((await findSetupBrain(noLocator, baseSettings, true)).source).toBe('scan')
  })

  it('puts marked brains above vaults and names them by creator', async () => {
    const { deps, docs, noLocator } = documents()
    makeVault(docs, 'Vault')
    await applySetupBrain(deps, baseSettings, { action: 'create', path: join(docs, 'A') })
    await applySetupBrain(deps, baseSettings, { action: 'create', path: join(docs, 'B') })
    const find = await findSetupBrain(noLocator, baseSettings, true)
    expect(find.candidates.map((c) => c.kind)).toEqual(['brain', 'brain', 'folder'])
    expect(find.candidates[0]?.name).toBe("Sirus's brain")
  })

  it('names a found brain', async () => {
    const { deps, docs } = documents()
    const made = await applySetupBrain(deps, baseSettings, {
      action: 'create',
      path: join(docs, 'Brain'),
    })
    const find = await findSetupBrain(deps, made.settings, false)
    expect(find.brain?.name).toBe("Sirus's brain")
  })
})
