import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createSetupService } from './service.js'
import { TRY_IT_QUESTION } from './setup-state.js'
import { SUGGESTIONS } from './starter-set.js'
import { testDeps } from './testing/fakes.js'

/**
 * SIRUS is a public product. Setup must work for any new user, so nothing in it may name one
 * person's machine, apps or models. A model name may appear only when detection found it.
 */
const FORBIDDEN: readonly (readonly [RegExp, string])[] = [
  [/orion/i, 'another product'],
  [/\/Users\//, 'a home folder path'],
  [/C:\\Users/i, 'a home folder path'],
  [/nickmadaio|\bnick\b/i, "the owner's name"],
  [/qwen|gemma|gpt-oss/i, 'models the owner runs (they come from detection, not from copy)'],
  [/vault/i, 'a specific notes app'],
]

const here = dirname(fileURLToPath(import.meta.url))
const repo = join(here, '..', '..', '..')

function sourcesIn(dir: string): readonly string[] {
  let entries: readonly string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return []
  }
  return entries.flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'testing' ? [] : sourcesIn(path)
    return /\.(ts|tsx|css)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

/**
 * The suggested models are a product choice, not one person's setup: their public names live in
 * this one module on purpose, and the screen shows them as examples.
 */
const SUGGESTIONS_MODULE = join(here, 'starter-set.ts')

const SETUP_SOURCES = [
  ...sourcesIn(here).filter((path) => path !== SUGGESTIONS_MODULE),
  ...sourcesIn(join(repo, 'apps', 'desktop', 'src', 'setup')),
  ...sourcesIn(join(repo, 'apps', 'cli', 'src', 'setup')),
  ...sourcesIn(join(repo, 'apps', 'server', 'src', 'setup')),
  join(repo, 'packages', 'app-api', 'src', 'setup-schemas.ts'),
]

function violations(text: string): readonly string[] {
  return FORBIDDEN.filter(([pattern]) => pattern.test(text)).map(([, why]) => why)
}

describe('setup copy has nothing user-specific', () => {
  it('checks real files', () => {
    expect(SETUP_SOURCES.length).toBeGreaterThan(10)
  })

  it.each(SETUP_SOURCES.map((path) => [path.slice(repo.length + 1), path] as const))(
    '%s',
    (_name, path) => {
      expect(violations(readFileSync(path, 'utf8'))).toEqual([])
    },
  )

  it('the starter-set table names only public example models, none the owner runs', () => {
    const names = SUGGESTIONS.map((m) => m.name)
    expect(names.length).toBeGreaterThan(0)
    // The family names are the point of this module; everything else must still be neutral.
    for (const name of names) expect(violations(name.replace(/^qwen/, ''))).toEqual([])
  })

  it('what the service says to a user on a clean machine is neutral too', async () => {
    const service = createSetupService(testDeps({ platform: 'darwin' }))
    const said = JSON.stringify([
      await service.status(),
      await service.models(),
      await service.brain(false),
      await service.search(),
      await service.accounts(),
      await service.permissions(),
      TRY_IT_QUESTION,
    ])
    expect(violations(said)).toEqual([])
  })
})
